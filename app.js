// 반짝 학급방 - Main Application Logic

const MAX_VIDEO_DURATION_SEC = 600; // 10 minutes
const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB safety cap for local IndexedDB

const SESSION_KEY = "classroom_hub_account_id";
const ACTIVE_CLASS_KEY = "classroom_hub_active_class";

const CLASS_SCOPED_STORES = new Set([
  STORES.ASSIGNMENTS,
  STORES.SUBMISSIONS,
  STORES.MATERIALS,
  STORES.ANNOUNCEMENTS,
  STORES.NOTIFICATIONS,
  STORES.COMMENTS,
  STORES.DISCUSSIONS,
  STORES.DISCUSSION_MESSAGES,
  STORES.GROUPS,
  STORES.GROUP_MESSAGES,
  STORES.BOARD_POSTS,
  STORES.ALBUM,
  STORES.UNIT_TESTS,
  STORES.UNIT_TEST_SUBMISSIONS
]);

const _rawDbPut = dbPut;
dbPut = function (storeName, item) {
  if (CLASS_SCOPED_STORES.has(storeName) && item && !item.classId) {
    item = { ...item, classId: state.activeClassId };
  }
  return _rawDbPut(storeName, item);
};

const CORE_CATEGORIES = ["국어", "수학", "사회", "과학", "도덕", "실과", "음악", "미술", "자율", "공모전", "토론", "동아리", "진로"];
const DEFAULT_EXTRA_CATEGORIES = ["체육", "영어", "독서", "기타", "", "", ""];
const TOTAL_CATEGORY_SLOTS = 20;

const CORE_UNIT_SUBCATEGORIES = ["국어", "수학", "사회"];
const DEFAULT_EXTRA_UNIT_SUBCATEGORIES = ["과학", "영어"];
const TOTAL_UNIT_SUB_SLOTS = 5;

const state = {
  currentUser: null, // { id, username, password, name, role }
  role: "student", // "student" | "teacher"
  currentStudent: "",
  activeTab: "dashboard",
  subjectFilter: "all",
  assignmentSubFilter: "all",
  materialCategoryFilter: "all",
  materialSubFilter: "all",
  materialSearch: "",
  materialTypeFilter: "all",
  categories: [...CORE_CATEGORIES, ...DEFAULT_EXTRA_CATEGORIES],
  unitSubcategories: [...CORE_UNIT_SUBCATEGORIES, ...DEFAULT_EXTRA_UNIT_SUBCATEGORIES],
  rankingCategoryFilter: "all",
  rankingSource: "assignments", // "assignments" | "unittests"
  rankingSort: "total",
  rankingPeriodType: "all", // "all" | "month" | "semester"
  rankingMonth: String(new Date().getMonth() + 1),
  rankingSemester: new Date().getMonth() + 1 <= 7 ? "1" : "2",
  unitTests: [],
  unitTestSubmissions: [],
  unitTestSubjectFilter: "all",
  pendingNewUtFile: null,
  pendingSubmitUtFile: null,
  assignments: [],
  submissions: [],
  materials: [],
  announcements: [],
  notifications: [],
  comments: [],
  accounts: [],
  discussions: [],
  discussionMessages: [],
  activeDiscussionId: null,
  discussionStanceFilter: "all",
  discussionStepFilter: "all",
  pendingDiscussionFile: null,
  groups: [],
  groupMessages: [],
  activeGroupId: null,
  pendingGroupFile: null,
  boardPosts: [],
  boardPostFilter: "all",
  pendingBoardPostFile: null,
  album: [],
  albumTypeFilter: "all",
  pendingAlbumFile: null,
  albumThumbUrls: [],
  classes: [],
  activeClassId: localStorage.getItem(ACTIVE_CLASS_KEY) || DEFAULT_CLASS_ID,
  openCommentKeys: new Set(["ann_default"]),
  pendingCommentFiles: new Map(),
  pendingSubmitFile: null,
  pendingSubmitMeta: null,
  pendingMaterialFile: null,
  pendingMaterialMeta: null,
  activePreviewUrls: []
};

// ---------- Helpers ----------

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1)} ${sizes[i]}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "00:00";
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatDateTime(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function getDueBadge(dueDateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(`${dueDateStr}T00:00:00`);
  const diffDays = Math.round((due - today) / 86400000);
  if (diffDays < 0) return { text: `마감 지남 (${Math.abs(diffDays)}일)`, cls: "tag-red" };
  if (diffDays === 0) return { text: "오늘 마감!", cls: "tag-red" };
  if (diffDays === 1) return { text: "내일 마감", cls: "tag-amber" };
  return { text: `D-${diffDays}`, cls: "tag-blue" };
}

function detectFileCategory(file) {
  const type = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  if (type.startsWith("video/") || /\.(mp4|webm|mov|m4v|avi|mkv)$/.test(name)) return "video";
  if (type.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp|bmp)$/.test(name)) return "image";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  return "other";
}

function categoryLabel(cat) {
  if (cat === "video") return "🎬 영상";
  if (cat === "image") return "🖼️ 사진";
  if (cat === "pdf") return "📄 PDF";
  return "📁 파일";
}

function getVideoDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("영상 정보를 읽을 수 없습니다."));
    };
    video.src = url;
  });
}

async function validateMediaFile(file, allowedTypes = ["video", "image", "pdf"]) {
  if (!file) {
    return { ok: false, message: "파일을 선택해 주세요." };
  }
  const category = detectFileCategory(file);
  if (category === "other") {
    return { ok: false, message: "영상, 사진, PDF 파일만 업로드할 수 있습니다." };
  }
  if (!allowedTypes.includes(category)) {
    const allowedText = allowedTypes.map(categoryLabel).join(", ");
    return { ok: false, message: `이 과제에서는 ${allowedText} 형식만 제출할 수 있어요.` };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      ok: false,
      message: `파일 크기가 너무 커요 (${formatBytes(file.size)}). 최대 ${formatBytes(MAX_FILE_SIZE_BYTES)} 이하로 올려주세요.`
    };
  }

  if (category === "video") {
    try {
      const duration = await getVideoDuration(file);
      if (duration > MAX_VIDEO_DURATION_SEC) {
        return {
          ok: false,
          category,
          duration,
          message: `영상 길이가 10분을 초과했어요 (현재 ${formatDuration(duration)}). 10분 이하의 영상만 제출할 수 있습니다.`
        };
      }
      return {
        ok: true,
        category,
        duration,
        message: `확인 완료! 영상 길이 ${formatDuration(duration)} / 최대 10:00 (${formatBytes(file.size)})`
      };
    } catch (err) {
      return { ok: false, message: err.message || "영상 파일을 확인할 수 없습니다." };
    }
  }

  return {
    ok: true,
    category,
    duration: null,
    message: `확인 완료! ${categoryLabel(category)} (${formatBytes(file.size)})`
  };
}

function showToast(message) {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

function clearPreviewUrls() {
  for (const u of state.activePreviewUrls) {
    URL.revokeObjectURL(u);
  }
  state.activePreviewUrls = [];
}

function createManagedObjectUrl(blob) {
  const url = URL.createObjectURL(blob);
  state.activePreviewUrls.push(url);
  return url;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Notifications ----------

async function pushNotification(title, body, targetTab = "dashboard") {
  const notif = {
    id: uid("notif"),
    title,
    body,
    targetTab,
    read: false,
    createdAt: Date.now()
  };
  await dbPut(STORES.NOTIFICATIONS, notif);
  state.notifications.unshift(notif);
  renderNotifBadge();

  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore browser notification errors on restricted origins
    }
  }
}

// ---------- Data Loading ----------

async function loadAllData() {
  await seedInitialDataIfNeeded();
  await seedDefaultAccountsIfNeeded();
  await seedDefaultDiscussionsIfNeeded();
  await seedDefaultGroupsIfNeeded();
  await seedDefaultBoardPostsIfNeeded();
  await seedDefaultClassesIfNeeded();

  // One-time teacher credential reset to teacher / 1234 as requested
  const resetFlag = await dbGet(STORES.META, "teacher_pw_reset_v1");
  if (!resetFlag) {
    const allAccs = await dbGetAll(STORES.ACCOUNTS);
    const teacherAcc = allAccs.find((a) => a.role === "teacher");
    await dbPut(STORES.ACCOUNTS, {
      id: teacherAcc ? teacherAcc.id : "acc_teacher",
      username: "teacher",
      password: "1234",
      name: teacherAcc ? teacherAcc.name : "담임 선생님",
      role: "teacher",
      createdAt: teacherAcc ? teacherAcc.createdAt : Date.now()
    });
    await dbPut(STORES.META, { key: "teacher_pw_reset_v1", value: true });
  }
  // One-time student roster update (20 students in ㄱ, ㄴ, ㄷ order, 4번 제외: student1~3, student5~21)
  const rosterFlag = await dbGet(STORES.META, "roster_seed_20_v3");
  if (!rosterFlag) {
    const allAccs = await dbGetAll(STORES.ACCOUNTS);
    for (const acc of allAccs) {
      if (acc.role === "student") {
        await dbDelete(STORES.ACCOUNTS, acc.id);
      }
    }
    for (const stuAcc of buildDefaultStudentAccounts()) {
      await dbPut(STORES.ACCOUNTS, stuAcc);
    }
    await dbPut(STORES.META, { key: "roster_seed_20_v3", value: true });
  }
  const [assignments, submissions, materials, announcements, notifications, comments, accounts, discussions, discussionMessages, groups, groupMessages, boardPosts, album, classes, unitTests, unitTestSubmissions] = await Promise.all([
    dbGetAll(STORES.ASSIGNMENTS),
    dbGetAll(STORES.SUBMISSIONS),
    dbGetAll(STORES.MATERIALS),
    dbGetAll(STORES.ANNOUNCEMENTS),
    dbGetAll(STORES.NOTIFICATIONS),
    dbGetAll(STORES.COMMENTS),
    dbGetAll(STORES.ACCOUNTS),
    dbGetAll(STORES.DISCUSSIONS),
    dbGetAll(STORES.DISCUSSION_MESSAGES),
    dbGetAll(STORES.GROUPS),
    dbGetAll(STORES.GROUP_MESSAGES),
    dbGetAll(STORES.BOARD_POSTS),
    dbGetAll(STORES.ALBUM),
    dbGetAll(STORES.CLASSES),
    dbGetAll(STORES.UNIT_TESTS),
    dbGetAll(STORES.UNIT_TEST_SUBMISSIONS)
  ]);

  state.classes = classes.sort((a, b) => b.year - a.year || b.createdAt - a.createdAt);
  if (!state.classes.some((c) => c.id === state.activeClassId) && state.classes.length > 0) {
    state.activeClassId = state.classes[0].id;
  }
  const inClass = (item) => (item.classId || DEFAULT_CLASS_ID) === state.activeClassId;

  state.assignments = assignments.filter(inClass).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  state.submissions = submissions.filter(inClass).sort((a, b) => b.submittedAt - a.submittedAt);
  state.materials = materials.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.announcements = announcements.filter(inClass).sort((a, b) => {
    if (a.priority === "important" && b.priority !== "important") return -1;
    if (b.priority === "important" && a.priority !== "important") return 1;
    return b.createdAt - a.createdAt;
  });
  state.notifications = notifications.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.comments = comments.sort((a, b) => a.createdAt - b.createdAt);
  state.accounts = accounts.sort((a, b) => {
    if (a.role === "teacher" && b.role !== "teacher") return -1;
    if (b.role === "teacher" && a.role !== "teacher") return 1;
    return a.name.localeCompare(b.name, "ko");
  });
  state.discussions = discussions.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.discussionMessages = discussionMessages.sort((a, b) => a.createdAt - b.createdAt);
  if (!state.activeDiscussionId && state.discussions.length > 0) {
    state.activeDiscussionId = state.discussions[0].id;
  }
  state.groups = groups.sort((a, b) => a.createdAt - b.createdAt);
  state.groupMessages = groupMessages.sort((a, b) => a.createdAt - b.createdAt);
  state.boardPosts = boardPosts.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.album = album.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.unitTests = unitTests.filter(inClass).sort((a, b) => b.createdAt - a.createdAt);
  state.unitTestSubmissions = unitTestSubmissions.filter(inClass).sort((a, b) => b.submittedAt - a.submittedAt);

  const savedCats = await dbGet(STORES.META, "categories_v5");
  if (savedCats && Array.isArray(savedCats.value) && savedCats.value.length === TOTAL_CATEGORY_SLOTS) {
    state.categories = savedCats.value;
  } else {
    state.categories = [...CORE_CATEGORIES, ...DEFAULT_EXTRA_CATEGORIES];
  }

  const savedUnitSubs = await dbGet(STORES.META, "unit_subcategories_v1");
  if (savedUnitSubs && Array.isArray(savedUnitSubs.value) && savedUnitSubs.value.length === TOTAL_UNIT_SUB_SLOTS) {
    state.unitSubcategories = savedUnitSubs.value;
  } else {
    state.unitSubcategories = [...CORE_UNIT_SUBCATEGORIES, ...DEFAULT_EXTRA_UNIT_SUBCATEGORIES];
  }

  syncSessionUser();
}

function syncSessionUser() {
  const savedId = sessionStorage.getItem(SESSION_KEY);
  const found = savedId ? state.accounts.find((a) => a.id === savedId) : null;
  state.currentUser = found || null;

  const loginGate = document.getElementById("loginGate");
  if (!state.currentUser) {
    loginGate.classList.remove("hidden");
    state.role = "student";
    state.currentStudent = "";
  } else {
    loginGate.classList.add("hidden");
    state.role = state.currentUser.role;
    state.currentStudent = state.currentUser.role === "student" ? state.currentUser.name : "";
  }
}

// ---------- Rendering ----------

function renderAll() {
  renderRoleUI();
  renderCategoriesUI();
  renderNotifBadge();
  renderDashboard();
  renderAssignments();
  renderUnitTests();
  renderMaterials();
  renderAnnouncements();
  renderDiscussions();
  renderGroups();
  renderBoardPosts();
  renderAlbum();
  renderRanking();
}

function renderRoleUI() {
  const isLoggedIn = Boolean(state.currentUser);
  const isTeacher = state.role === "teacher";

  const classSelector = document.getElementById("classSelector");
  if (classSelector) {
    classSelector.classList.toggle("hidden", !isLoggedIn);
    classSelector.innerHTML = state.classes
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === state.activeClassId ? "selected" : ""}>${escapeHtml(c.name)}${c.isArchived ? " (이전 학급)" : ""}</option>`
      )
      .join("");
  }

  const activeCls = state.classes.find((c) => c.id === state.activeClassId);
  const banner = document.getElementById("archivedClassBanner");
  if (banner) {
    if (isLoggedIn && activeCls && activeCls.isArchived) {
      banner.textContent = `📁 이전 학급(${activeCls.name})을 열람 중입니다. 지난 과제·자료·앨범·알림장을 확인할 수 있어요.`;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  document.getElementById("btnOpenClassManager").classList.toggle("hidden", !isLoggedIn || !isTeacher);

  const badge = document.getElementById("currentUserBadge");
  if (isLoggedIn) {
    badge.textContent = isTeacher
      ? `👩‍🏫 ${state.currentUser.name} (${state.currentUser.username})`
      : `🧒 ${state.currentUser.name} (${state.currentUser.username})`;
  } else {
    badge.textContent = "로그인 필요";
  }

  document.getElementById("btnOpenAccountManager").classList.toggle("hidden", !isLoggedIn || !isTeacher);
  document.getElementById("btnLogout").classList.toggle("hidden", !isLoggedIn);
  document.getElementById("btnQuickSubmit").classList.toggle("hidden", isTeacher);
  document.getElementById("btnQuickNewAssignment").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCreateAssignment").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCreateUnitTest").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenUnitSubManager").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCreateAnnouncement").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCreateDiscussion").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCreateGroup").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCategoryManagerAssign").classList.toggle("hidden", !isTeacher);
  document.getElementById("btnOpenCategoryManagerMat").classList.toggle("hidden", !isTeacher);

  const welcomeTitle = document.getElementById("welcomeTitle");
  const welcomeDesc = document.getElementById("welcomeDesc");
  if (!isLoggedIn) {
    welcomeTitle.textContent = "반짝 학급방에 오신 것을 환영해요!";
    welcomeDesc.textContent = "로그인 후 과제, 자료, 알림장을 이용할 수 있어요.";
  } else if (isTeacher) {
    welcomeTitle.textContent = `${state.currentUser.name}, 오늘의 학급 현황을 확인해 보세요!`;
    welcomeDesc.textContent = "과제·자료·알림장과 학생 로그인 아이디/비밀번호를 관리할 수 있어요.";
  } else {
    welcomeTitle.textContent = `안녕, ${state.currentStudent}! 오늘의 학급 소식을 확인해 볼까요?`;
    welcomeDesc.textContent = "제출해야 할 과제와 선생님이 올린 자료, 알림장을 한눈에 볼 수 있어요.";
  }
}

function renderNotifBadge() {
  const unread = state.notifications.filter((n) => !n.read).length;
  const badge = document.getElementById("notifUnreadBadge");
  badge.textContent = unread > 99 ? "99+" : String(unread);
  badge.classList.toggle("hidden", unread === 0);
}

function renderDashboard() {
  const statsGrid = document.getElementById("statsGrid");
  const mySubs = state.submissions.filter((s) => s.studentName === state.currentStudent);
  const mySubmittedIds = new Set(mySubs.map((s) => s.assignmentId));
  const pendingCount = state.assignments.filter((a) => !mySubmittedIds.has(a.id)).length;
  const unreadNotifCount = state.notifications.filter((n) => !n.read).length;

  const stats = state.role === "teacher"
    ? [
        { icon: "📝", bg: "#eff6ff", value: state.assignments.length, label: "등록된 과제" },
        { icon: "📥", bg: "#ecfdf5", value: state.submissions.length, label: "전체 제출물" },
        { icon: "📚", bg: "#f5f3ff", value: state.materials.length, label: "공유된 자료" },
        { icon: "🔔", bg: "#fffbeb", value: unreadNotifCount, label: "읽지 않은 알림" }
      ]
    : [
        { icon: "⏰", bg: "#fffbeb", value: pendingCount, label: "남은 과제" },
        { icon: "✅", bg: "#ecfdf5", value: mySubmittedIds.size, label: "내가 제출한 과제" },
        { icon: "📚", bg: "#f5f3ff", value: state.materials.length, label: "공유 자료" },
        { icon: "🔔", bg: "#eff6ff", value: unreadNotifCount, label: "새 알림" }
      ];

  statsGrid.innerHTML = stats
    .map(
      (s) => `
      <div class="stat-card">
        <div class="stat-icon" style="background:${s.bg}">${s.icon}</div>
        <div>
          <div class="stat-value">${s.value}</div>
          <div class="stat-label">${escapeHtml(s.label)}</div>
        </div>
      </div>
    `
    )
    .join("");

  // Dashboard upcoming assignments
  const dashAssign = document.getElementById("dashboardAssignments");
  const topAssignments = state.assignments.slice(0, 4);
  if (topAssignments.length === 0) {
    dashAssign.innerHTML = `<div class="mini-item"><div class="mini-item-sub">등록된 과제가 아직 없어요.</div></div>`;
  } else {
    dashAssign.innerHTML = topAssignments
      .map((a) => {
        const due = getDueBadge(a.dueDate);
        const mySub = state.submissions.find((s) => s.assignmentId === a.id && s.studentName === state.currentStudent);
        const statusTag =
          state.role === "student"
            ? mySub
              ? `<span class="tag tag-green">${mySub.status || "제출 완료"}</span>`
              : `<span class="tag tag-amber">미제출</span>`
            : `<span class="tag tag-purple">${state.submissions.filter((s) => s.assignmentId === a.id).length}명 제출</span>`;
        return `
          <div class="mini-item">
            <div class="mini-item-main">
              <div class="mini-item-title">${escapeHtml(a.title)}</div>
              <div class="mini-item-sub">${escapeHtml(a.subject)} · 마감 ${a.dueDate}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
              <span class="tag ${due.cls}">${due.text}</span>
              ${statusTag}
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Dashboard announcements
  const dashAnn = document.getElementById("dashboardAnnouncements");
  const topAnn = state.announcements.slice(0, 4);
  if (topAnn.length === 0) {
    dashAnn.innerHTML = `<div class="mini-item"><div class="mini-item-sub">등록된 알림장이 없어요.</div></div>`;
  } else {
    dashAnn.innerHTML = topAnn
      .map(
        (ann) => `
        <div class="mini-item">
          <div class="mini-item-main">
            <div class="mini-item-title">${ann.priority === "important" ? "📌 " : ""}${escapeHtml(ann.title)}</div>
            <div class="mini-item-sub">${escapeHtml(ann.author)} · ${formatDateTime(ann.createdAt)}</div>
          </div>
          ${ann.priority === "important" ? `<span class="tag tag-red">중요</span>` : `<span class="tag tag-gray">안내</span>`}
        </div>
      `
      )
      .join("");
  }
}

function renderAssignments() {
  const container = document.getElementById("assignmentsList");
  const filtered =
    state.subjectFilter === "all"
      ? state.assignments
      : state.assignments.filter((a) => a.subject === state.subjectFilter);

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">해당 과목에 등록된 과제가 없습니다.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((a) => {
      const due = getDueBadge(a.dueDate);
      const allowedLabels = (a.allowedTypes || ["video", "image", "pdf"]).map(categoryLabel).join(" · ");
      const subs = state.submissions.filter((s) => s.assignmentId === a.id);
      const mySub = subs.find((s) => s.studentName === state.currentStudent);

      let statusHtml = "";
      let actionButtons = "";

      if (state.role === "teacher") {
        statusHtml = `<span class="tag tag-purple">제출 ${subs.length}건</span>`;
        actionButtons = `
          <button type="button" class="btn btn-primary btn-sm" onclick="openSubmissionsModal('${a.id}')">제출 현황 보기 (${subs.length})</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteAssignment('${a.id}')">삭제</button>
        `;
      } else {
        if (mySub) {
          const statusCls = mySub.status === "확인 완료" ? "tag-green" : mySub.status === "다시 제출" ? "tag-red" : "tag-blue";
          const scoreBadge = Number.isFinite(mySub.score) ? ` <span class="tag tag-amber">⭐ ${mySub.score}점</span>` : "";
          statusHtml = `<span style="display:flex;gap:4px;flex-wrap:wrap;"><span class="tag ${statusCls}">${escapeHtml(mySub.status || "제출 완료")}</span>${scoreBadge}</span>`;
          actionButtons = `
            <button type="button" class="btn btn-secondary btn-sm" onclick="previewSubmission('${mySub.id}')">내 과제 보기</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="openSubmitModal('${a.id}')">다시 제출</button>
          `;
        } else {
          statusHtml = `<span class="tag tag-amber">미제출</span>`;
          actionButtons = `
            <button type="button" class="btn btn-primary btn-sm" onclick="openSubmitModal('${a.id}')">과제 제출하기</button>
          `;
        }
      }

      const teacherFeedback =
        state.role === "student" && mySub && mySub.feedback
          ? `<div class="info-box"><strong>👩‍🏫 선생님 피드백:</strong> ${escapeHtml(mySub.feedback)}</div>`
          : "";

      return `
        <article class="item-card">
          <div class="item-top">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="tag tag-blue">${escapeHtml(a.subject)}</span>
              ${a.subject === "단원평가" && a.subSubject ? `<span class="tag tag-purple">${escapeHtml(a.subSubject)}</span>` : ""}
              <span class="tag ${due.cls}">${due.text}</span>
            </div>
            ${statusHtml}
          </div>
          <h3 class="item-title">${escapeHtml(a.title)}</h3>
          <p class="item-desc">${escapeHtml(a.description)}</p>
          <div class="item-meta">
            <span>📅 마감: ${a.dueDate}</span>
            <span>📎 ${allowedLabels}</span>
          </div>
          ${teacherFeedback}
          <div class="item-actions">${actionButtons}</div>
          ${renderCommentsSection("assignment", a.id)}
        </article>
      `;
    })
    .join("");
}

function renderMaterials() {
  const container = document.getElementById("materialsList");
  const q = state.materialSearch.trim().toLowerCase();
  const filtered = state.materials.filter((m) => {
    const matchCategory = state.materialCategoryFilter === "all" || m.subject === state.materialCategoryFilter;
    const matchType = state.materialTypeFilter === "all" || m.category === state.materialTypeFilter;
    const matchQuery =
      !q ||
      m.title.toLowerCase().includes(q) ||
      (m.description || "").toLowerCase().includes(q) ||
      (m.subject || "").toLowerCase().includes(q);
    return matchCategory && matchType && matchQuery;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">공유된 학습 자료가 없습니다. '+ 자료 공유하기' 버튼을 눌러 자료를 올려보세요!</div>`;
    return;
  }

  container.innerHTML = filtered
    .map(
      (m) => `
      <article class="item-card">
        <div class="item-top">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="tag tag-purple">${escapeHtml(m.subject)}</span>
            ${m.subject === "단원평가" && m.subSubject ? `<span class="tag tag-blue">${escapeHtml(m.subSubject)}</span>` : ""}
          </div>
          <span class="tag tag-gray">${categoryLabel(m.category)}</span>
        </div>
        <h3 class="item-title">${escapeHtml(m.title)}</h3>
        <p class="item-desc">${escapeHtml(m.description || "설명이 없습니다.")}</p>
        <div class="item-meta">
          <span>👤 ${escapeHtml(m.uploader)}</span>
          <span>💾 ${formatBytes(m.fileSize)}</span>
          ${m.duration ? `<span>⏱️ ${formatDuration(m.duration)}</span>` : ""}
          <span>🕒 ${formatDateTime(m.createdAt)}</span>
        </div>
        <div class="item-actions">
          <button type="button" class="btn btn-primary btn-sm" onclick="previewMaterial('${m.id}')">미리보기</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="downloadMaterial('${m.id}')">다운로드</button>
          ${state.role === "teacher" ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteMaterial('${m.id}')">삭제</button>` : ""}
        </div>
        ${renderCommentsSection("material", m.id)}
      </article>
    `
    )
    .join("");
}

function renderAnnouncements() {
  const container = document.getElementById("announcementsList");
  if (state.announcements.length === 0) {
    container.innerHTML = `<div class="empty-state">등록된 알림장이 없습니다.</div>`;
    return;
  }

  container.innerHTML = state.announcements
    .map((ann) => {
      const ackList = Array.isArray(ann.acknowledgedBy) ? ann.acknowledgedBy : [];
      const isAcked = ackList.includes(state.currentStudent);
      const ackBar =
        state.role === "student"
          ? `
            <div class="ack-bar">
              <button type="button" class="ack-btn ${isAcked ? "confirmed" : ""}" onclick="toggleAnnouncementAck('${ann.id}')">
                ${isAcked ? "✅ 확인 완료" : "✋ 확인했어요"}
              </button>
              <span class="hint">${ackList.length}명의 친구가 확인했어요</span>
            </div>
          `
          : `
            <div class="ack-bar">
              <span class="tag tag-green">✅ 확인 ${ackList.length}명</span>
              <span class="hint">${ackList.length > 0 ? escapeHtml(ackList.join(", ")) : "아직 확인한 학생이 없습니다."}</span>
            </div>
          `;

      return `
      <article class="item-card">
        <div class="item-top">
          <div style="display:flex;gap:8px;align-items:center;">
            ${ann.priority === "important" ? `<span class="tag tag-red">📌 중요 공지</span>` : `<span class="tag tag-blue">📢 일반 안내</span>`}
            <span class="hint">${escapeHtml(ann.author)} · ${formatDateTime(ann.createdAt)}</span>
          </div>
          ${state.role === "teacher" ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteAnnouncement('${ann.id}')">삭제</button>` : ""}
        </div>
        <h3 class="item-title">${escapeHtml(ann.title)}</h3>
        <p class="item-desc">${escapeHtml(ann.body)}</p>
        ${ackBar}
        ${renderCommentsSection("announcement", ann.id, { defaultOpen: true })}
      </article>
    `;
    })
    .join("");
}

function renderNotifDrawer() {
  const list = document.getElementById("notifList");
  if (state.notifications.length === 0) {
    list.innerHTML = `<div class="empty-state">도착한 알림이 없습니다.</div>`;
    return;
  }

  list.innerHTML = state.notifications
    .map(
      (n) => `
      <div class="notif-item ${n.read ? "" : "unread"}" onclick="handleNotifClick('${n.id}')">
        <div class="notif-item-title">${escapeHtml(n.title)}</div>
        <div class="notif-item-body">${escapeHtml(n.body)}</div>
        <div class="notif-item-time">${formatDateTime(n.createdAt)}</div>
      </div>
    `
    )
    .join("");
}

// ---------- Modals & Tab Navigation ----------

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
  if (id === "modalPreview" || id === "modalSubmitAssignment") {
    clearPreviewUrls();
  }
}

// ---------- Assignment Submission Flow ----------

window.openSubmitModal = function (assignmentId) {
  const assign = state.assignments.find((a) => a.id === assignmentId);
  if (!assign) return;

  document.getElementById("submitAssignmentId").value = assign.id;
  document.getElementById("submitStudentName").value = state.currentStudent;
  document.getElementById("submitNote").value = "";
  document.getElementById("submitFileInput").value = "";
  state.pendingSubmitFile = null;
  state.pendingSubmitMeta = null;

  const valEl = document.getElementById("submitFileValidation");
  valEl.className = "validation-msg hidden";
  valEl.textContent = "";

  const prevEl = document.getElementById("submitFilePreview");
  prevEl.className = "file-preview hidden";
  prevEl.innerHTML = "";

  const allowedLabels = (assign.allowedTypes || ["video", "image", "pdf"]).map(categoryLabel).join(", ");
  document.getElementById("submitAssignmentInfo").innerHTML = `
    <strong>${escapeHtml(assign.title)}</strong> (${escapeHtml(assign.subject)} · 마감 ${assign.dueDate})<br/>
    <span class="hint">제출 가능 형식: ${allowedLabels} (영상은 10분 이하)</span>
  `;

  openModal("modalSubmitAssignment");
};

async function handleSubmitFileChange(file) {
  const assignId = document.getElementById("submitAssignmentId").value;
  const assign = state.assignments.find((a) => a.id === assignId);
  const allowed = assign?.allowedTypes || ["video", "image", "pdf"];

  const valEl = document.getElementById("submitFileValidation");
  const prevEl = document.getElementById("submitFilePreview");
  const btn = document.getElementById("btnConfirmSubmit");

  clearPreviewUrls();
  prevEl.className = "file-preview hidden";
  prevEl.innerHTML = "";

  if (!file) {
    state.pendingSubmitFile = null;
    state.pendingSubmitMeta = null;
    valEl.className = "validation-msg hidden";
    btn.disabled = false;
    return;
  }

  valEl.className = "validation-msg";
  valEl.textContent = "파일을 확인하는 중입니다...";

  const result = await validateMediaFile(file, allowed);
  if (!result.ok) {
    state.pendingSubmitFile = null;
    state.pendingSubmitMeta = null;
    valEl.className = "validation-msg error";
    valEl.textContent = `⚠️ ${result.message}`;
    btn.disabled = true;
    return;
  }

  state.pendingSubmitFile = file;
  state.pendingSubmitMeta = result;
  valEl.className = "validation-msg ok";
  valEl.textContent = `✅ ${result.message}`;
  btn.disabled = false;

  const url = createManagedObjectUrl(file);
  prevEl.className = "file-preview";
  if (result.category === "video") {
    prevEl.innerHTML = `<video controls src="${url}"></video>`;
  } else if (result.category === "image") {
    prevEl.innerHTML = `<img src="${url}" alt="선택한 사진 미리보기" />`;
  } else {
    prevEl.innerHTML = `<p style="margin:0;font-weight:600;">📄 ${escapeHtml(file.name)} (${formatBytes(file.size)})</p>`;
  }
}

// ---------- Teacher Submissions Review ----------

window.openSubmissionsModal = function (assignmentId) {
  const assign = state.assignments.find((a) => a.id === assignmentId);
  if (!assign) return;

  const subs = state.submissions.filter((s) => s.assignmentId === assignmentId);
  document.getElementById("submissionsModalTitle").textContent = `📥 제출 현황: ${assign.title}`;
  const body = document.getElementById("submissionsModalBody");

  if (subs.length === 0) {
    body.innerHTML = `<div class="empty-state">아직 제출한 학생이 없습니다.</div>`;
  } else {
    body.innerHTML = subs
      .map(
        (s) => `
        <div class="submission-row">
          <div class="submission-row-top">
            <div>
              <strong>${escapeHtml(s.studentName)}</strong>
              <span class="tag tag-gray">${categoryLabel(s.category)}</span>
              ${s.duration ? `<span class="tag tag-blue">⏱️ ${formatDuration(s.duration)}</span>` : ""}
              <span class="hint"> · ${formatBytes(s.fileSize)} · ${formatDateTime(s.submittedAt)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" onclick="previewSubmission('${s.id}')">보기</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="downloadSubmission('${s.id}')">다운로드</button>
            </div>
          </div>
          ${s.note ? `<div class="hint">💬 학생 메모: ${escapeHtml(s.note)}</div>` : ""}
          <form class="feedback-form" onsubmit="saveSubmissionFeedback(event, '${s.id}', '${assignmentId}')">
            <select name="status" class="select-input">
              <option value="제출 완료" ${s.status === "제출 완료" ? "selected" : ""}>제출 완료</option>
              <option value="확인 완료" ${s.status === "확인 완료" ? "selected" : ""}>확인 완료</option>
              <option value="다시 제출" ${s.status === "다시 제출" ? "selected" : ""}>다시 제출</option>
            </select>
            <input type="number" name="score" min="0" max="100" value="${Number.isFinite(s.score) ? s.score : ""}" placeholder="점수(0~100)" />
            <input type="text" name="feedback" value="${escapeHtml(s.feedback || "")}" placeholder="학생에게 칭찬이나 피드백을 적어주세요" />
            <button type="submit" class="btn btn-secondary btn-sm">저장</button>
          </form>
          ${renderCommentsSection("submission", s.id, { defaultOpen: true })}
        </div>
      `
      )
      .join("");
  }

  openModal("modalSubmissions");
};

window.saveSubmissionFeedback = async function (event, subId, assignmentId) {
  event.preventDefault();
  const form = event.target;
  const sub = state.submissions.find((s) => s.id === subId);
  if (!sub) return;

  sub.status = form.status.value;
  const rawScore = form.score.value.trim();
  sub.score = rawScore === "" ? null : Math.max(0, Math.min(100, Number(rawScore)));
  sub.feedback = form.feedback.value.trim();
  await dbPut(STORES.SUBMISSIONS, sub);

  const assign = state.assignments.find((a) => a.id === assignmentId);
  const scoreMsg = Number.isFinite(sub.score) ? ` · ${sub.score}점` : "";
  await pushNotification(
    `👩‍🏫 과제 평가: ${assign ? assign.title : "과제"}`,
    `${sub.studentName} 학생의 과제가 '${sub.status}${scoreMsg}' 처리되었어요.${sub.feedback ? ` (${sub.feedback})` : ""}`,
    "assignments"
  );

  renderAll();
  showToast("평가와 피드백이 저장되었습니다.");
};

// ---------- Preview & Download ----------

function renderBlobPreview(title, blob, fileName, category) {
  clearPreviewUrls();
  const url = createManagedObjectUrl(blob);
  document.getElementById("previewModalTitle").textContent = title;
  const body = document.getElementById("previewModalBody");

  let mediaHtml = "";
  if (category === "video") {
    mediaHtml = `<video controls autoplay src="${url}"></video>`;
  } else if (category === "image") {
    mediaHtml = `<img src="${url}" alt="${escapeHtml(fileName)}" />`;
  } else if (category === "pdf") {
    mediaHtml = `<iframe src="${url}" title="${escapeHtml(fileName)}"></iframe>`;
  }

  body.innerHTML = `
    <div class="preview-media-full">${mediaHtml}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <span class="hint">${escapeHtml(fileName)} (${formatBytes(blob.size)})</span>
      <button type="button" class="btn btn-primary btn-sm" id="btnPreviewDownload">파일 다운로드</button>
    </div>
  `;
  document.getElementById("btnPreviewDownload").onclick = () => downloadBlob(blob, fileName);
  openModal("modalPreview");
}

window.previewSubmission = function (subId) {
  const sub = state.submissions.find((s) => s.id === subId);
  if (!sub || !sub.fileBlob) return;
  renderBlobPreview(`${sub.studentName} 학생 과제 미리보기`, sub.fileBlob, sub.fileName, sub.category);
};

window.downloadSubmission = function (subId) {
  const sub = state.submissions.find((s) => s.id === subId);
  if (!sub || !sub.fileBlob) return;
  downloadBlob(sub.fileBlob, sub.fileName);
};

window.previewMaterial = function (matId) {
  const mat = state.materials.find((m) => m.id === matId);
  if (!mat || !mat.fileBlob) return;
  renderBlobPreview(mat.title, mat.fileBlob, mat.fileName, mat.category);
};

window.downloadMaterial = function (matId) {
  const mat = state.materials.find((m) => m.id === matId);
  if (!mat || !mat.fileBlob) return;
  downloadBlob(mat.fileBlob, mat.fileName);
};

// ---------- Delete Handlers ----------

window.deleteAssignment = async function (id) {
  if (!confirm("이 과제를 삭제할까요? 제출된 기록도 함께 정리됩니다.")) return;
  await dbDelete(STORES.ASSIGNMENTS, id);
  const relatedSubs = state.submissions.filter((s) => s.assignmentId === id);
  for (const s of relatedSubs) {
    await dbDelete(STORES.SUBMISSIONS, s.id);
  }
  await loadAllData();
  renderAll();
  showToast("과제가 삭제되었습니다.");
};

window.deleteMaterial = async function (id) {
  if (!confirm("이 자료를 삭제할까요?")) return;
  await dbDelete(STORES.MATERIALS, id);
  await loadAllData();
  renderAll();
  showToast("자료가 삭제되었습니다.");
};

window.deleteAnnouncement = async function (id) {
  if (!confirm("이 알림장을 삭제할까요?")) return;
  await dbDelete(STORES.ANNOUNCEMENTS, id);
  await loadAllData();
  renderAll();
  showToast("알림장이 삭제되었습니다.");
};

window.handleNotifClick = async function (id) {
  const notif = state.notifications.find((n) => n.id === id);
  if (!notif) return;
  if (!notif.read) {
    notif.read = true;
    await dbPut(STORES.NOTIFICATIONS, notif);
    renderNotifBadge();
    renderNotifDrawer();
  }
  if (notif.targetTab) {
    switchTab(notif.targetTab);
  }
  document.getElementById("notifDrawer").classList.add("hidden");
};

// ---------- Event Listeners & Init ----------

function setupEventListeners() {
  // Login Form
  document.getElementById("formLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("loginErrorMsg");
    try {
      if (state.accounts.length === 0) {
        await loadAllData();
      }
      const username = document.getElementById("loginUsername").value.trim();
      const password = document.getElementById("loginPassword").value.trim();

      const acc = state.accounts.find((a) => a.username === username && a.password === password);
      if (!acc) {
        errEl.textContent = "⚠️ 아이디 또는 비밀번호가 올바르지 않습니다.";
        errEl.classList.remove("hidden");
        return;
      }

      errEl.classList.add("hidden");
      sessionStorage.setItem(SESSION_KEY, acc.id);
      syncSessionUser();
      e.target.reset();
      renderAll();
      showToast(`${acc.name}님, 환영합니다!`);
    } catch (err) {
      errEl.textContent = `⚠️ 로그인 처리 중 오류가 발생했습니다: ${err?.message || err}`;
      errEl.classList.remove("hidden");
    }
  });

  // Logout
  document.getElementById("btnLogout").addEventListener("click", () => {
    sessionStorage.removeItem(SESSION_KEY);
    syncSessionUser();
    renderAll();
    showToast("로그아웃되었습니다.");
  });

  // Account Manager (Teacher Only)
  document.getElementById("btnOpenAccountManager").addEventListener("click", () => {
    if (state.role !== "teacher") return;
    renderAccountManagerList();
    openModal("modalAccountManager");
  });

  document.getElementById("formAddAccount").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const name = document.getElementById("newAccName").value.trim();
    const username = document.getElementById("newAccUsername").value.trim();
    const password = document.getElementById("newAccPassword").value.trim();

    if (state.accounts.some((a) => a.username === username)) {
      showToast("이미 사용 중인 아이디입니다.");
      return;
    }

    const newAcc = {
      id: uid("acc"),
      username,
      password,
      name,
      role: "student",
      createdAt: Date.now()
    };
    await dbPut(STORES.ACCOUNTS, newAcc);
    e.target.reset();
    await loadAllData();
    renderAccountManagerList();
    showToast(`${name} 학생 계정이 추가되었습니다.`);
  });

  // Nav Tabs
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.goto));
  });

  // Quick Dashboard Actions
  document.getElementById("btnQuickSubmit").addEventListener("click", () => {
    const firstPending = state.assignments.find(
      (a) => !state.submissions.some((s) => s.assignmentId === a.id && s.studentName === state.currentStudent)
    );
    if (firstPending) {
      openSubmitModal(firstPending.id);
    } else if (state.assignments[0]) {
      openSubmitModal(state.assignments[0].id);
    } else {
      switchTab("assignments");
    }
  });
  document.getElementById("btnQuickNewAssignment").addEventListener("click", () => openModal("modalCreateAssignment"));

  // Close Modals
  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", () => closeModal(el.dataset.closeModal));
  });

  // Category Manager (Teacher Only)
  document.getElementById("btnOpenCategoryManagerAssign").addEventListener("click", openCategoryManagerModal);
  document.getElementById("btnOpenCategoryManagerMat").addEventListener("click", openCategoryManagerModal);
  document.getElementById("btnOpenUnitSubManager").addEventListener("click", openCategoryManagerModal);
  document.getElementById("btnResetCategories").addEventListener("click", () => {
    const defaults = [...CORE_CATEGORIES, ...DEFAULT_EXTRA_CATEGORIES];
    document.querySelectorAll('input[name="categorySlot"]').forEach((input, idx) => {
      input.value = defaults[idx] || "";
    });
    const subDefaults = [...CORE_UNIT_SUBCATEGORIES, ...DEFAULT_EXTRA_UNIT_SUBCATEGORIES];
    document.querySelectorAll('input[name="unitSubSlot"]').forEach((input, idx) => {
      input.value = subDefaults[idx] || "";
    });
  });
  document.getElementById("formCategoryManager").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const values = Array.from(document.querySelectorAll('input[name="categorySlot"]')).map((i) => i.value.trim());
    const subValues = Array.from(document.querySelectorAll('input[name="unitSubSlot"]')).map((i) => i.value.trim());
    state.categories = values;
    state.unitSubcategories = subValues;
    await dbPut(STORES.META, { key: "categories_v5", value: values });
    await dbPut(STORES.META, { key: "unit_subcategories_v1", value: subValues });
    broadcastLiveSync();
    renderAll();
    closeModal("modalCategoryManager");
    showToast("카테고리가 저장되었습니다.");
  });

  // Ranking Source, Period & Sort Filter
  document.querySelectorAll("#rankingSourceFilter .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.rankingSource = pill.dataset.source;
      state.rankingCategoryFilter = "all";
      document.querySelectorAll("#rankingSourceFilter .pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      renderCategoriesUI();
      renderRanking();
    });
  });

  const monthSel = document.getElementById("rankingMonthSelect");
  if (monthSel) {
    monthSel.innerHTML = Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1);
      return `<option value="${m}" ${m === state.rankingMonth ? "selected" : ""}>${m}월</option>`;
    }).join("");
    monthSel.addEventListener("change", (e) => {
      state.rankingMonth = e.target.value;
      renderRanking();
    });
  }

  const semSel = document.getElementById("rankingSemesterSelect");
  if (semSel) {
    semSel.value = state.rankingSemester;
    semSel.addEventListener("change", (e) => {
      state.rankingSemester = e.target.value;
      renderRanking();
    });
  }

  document.querySelectorAll("#rankingPeriodTypeFilter .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.rankingPeriodType = pill.dataset.period;
      document.querySelectorAll("#rankingPeriodTypeFilter .pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      if (monthSel) monthSel.classList.toggle("hidden", state.rankingPeriodType !== "month");
      if (semSel) semSel.classList.toggle("hidden", state.rankingPeriodType !== "semester");
      renderRanking();
    });
  });

  // Ranking Sort Filter
  document.querySelectorAll("#rankingSortFilter .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.rankingSort = pill.dataset.sort;
      document.querySelectorAll("#rankingSortFilter .pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      renderRanking();
    });
  });

  // Material Search & Type Filter
  document.getElementById("materialSearchInput").addEventListener("input", (e) => {
    state.materialSearch = e.target.value;
    renderMaterials();
  });
  document.getElementById("materialTypeFilter").addEventListener("change", (e) => {
    state.materialTypeFilter = e.target.value;
    renderMaterials();
  });

  // Open Create Modals
  document.getElementById("btnOpenCreateAssignment").addEventListener("click", () => {
    const defaultDue = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10);
    document.getElementById("newAssignDue").value = defaultDue;
    openModal("modalCreateAssignment");
  });
  document.getElementById("btnOpenUploadMaterial").addEventListener("click", () => {
    document.getElementById("matUploader").value = state.role === "teacher" ? "담임 선생님" : state.currentStudent;
    document.getElementById("matFileValidation").className = "validation-msg hidden";
    document.getElementById("btnConfirmMaterial").disabled = false;
    openModal("modalUploadMaterial");
  });
  document.getElementById("btnOpenCreateAnnouncement").addEventListener("click", () => {
    openModal("modalCreateAnnouncement");
  });
  document.getElementById("btnOpenCreateDiscussion").addEventListener("click", () => {
    openModal("modalCreateDiscussion");
  });
  document.getElementById("formCreateDiscussion").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const newRoom = {
      id: uid("disc"),
      title: document.getElementById("newDiscTitle").value.trim(),
      mode: document.getElementById("newDiscMode").value,
      description: document.getElementById("newDiscDesc").value.trim(),
      creator: state.currentUser ? state.currentUser.name : "담임 선생님",
      isOpen: true,
      createdAt: Date.now()
    };
    await dbPut(STORES.DISCUSSIONS, newRoom);
    state.activeDiscussionId = newRoom.id;
    await pushNotification("💬 새 토론방이 열렸어요!", newRoom.title, "discussions");
    broadcastLiveSync();
    e.target.reset();
    await loadAllData();
    renderAll();
    closeModal("modalCreateDiscussion");
    showToast("새 토론방이 열렸습니다!");
  });
  document.getElementById("btnOpenCreateGroup").addEventListener("click", () => {
    const wrap = document.getElementById("newGroupMembersWrap");
    const students = state.accounts.filter((a) => a.role === "student");
    wrap.innerHTML =
      students.length === 0
        ? `<span class="hint">등록된 학생 계정이 없습니다.</span>`
        : students
            .map(
              (s) =>
                `<label><input type="checkbox" name="groupMembers" value="${escapeHtml(s.name)}" /> ${escapeHtml(s.name)}</label>`
            )
            .join("");
    openModal("modalCreateGroup");
  });
  document.getElementById("formCreateGroup").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const members = Array.from(document.querySelectorAll('input[name="groupMembers"]:checked')).map((c) => c.value);
    if (members.length === 0) {
      showToast("최소 1명 이상의 모둠원을 선택해 주세요.");
      return;
    }
    const newGroup = {
      id: uid("grp"),
      name: document.getElementById("newGroupName").value.trim(),
      topic: document.getElementById("newGroupTopic").value.trim(),
      members,
      memo: "",
      createdAt: Date.now()
    };
    await dbPut(STORES.GROUPS, newGroup);
    state.activeGroupId = newGroup.id;
    await pushNotification("👥 새 모둠 회의방", `${newGroup.name} 모둠이 만들어졌어요! (${members.join(", ")})`, "groups");
    broadcastLiveSync();
    e.target.reset();
    await loadAllData();
    renderAll();
    closeModal("modalCreateGroup");
    showToast("새 모둠이 만들어졌습니다!");
  });

  // Dropzone & File Input for Assignment Submit
  const submitInput = document.getElementById("submitFileInput");
  const dropzone = document.getElementById("submitDropzone");
  submitInput.addEventListener("change", (e) => handleSubmitFileChange(e.target.files[0]));
  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  });
  dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
    if (e.dataTransfer.files[0]) {
      submitInput.files = e.dataTransfer.files;
      handleSubmitFileChange(e.dataTransfer.files[0]);
    }
  });

  // Submit Assignment Form
  document.getElementById("formSubmitAssignment").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.pendingSubmitFile || !state.pendingSubmitMeta) {
      showToast("유효한 과제 파일(10분 이하 영상, 사진, PDF)을 선택해 주세요.");
      return;
    }

    const assignmentId = document.getElementById("submitAssignmentId").value;
    const studentName = document.getElementById("submitStudentName").value.trim() || state.currentStudent;
    const note = document.getElementById("submitNote").value.trim();

    // Replace existing submission by the same student for this assignment
    const existing = state.submissions.find((s) => s.assignmentId === assignmentId && s.studentName === studentName);
    const subRecord = {
      id: existing ? existing.id : uid("sub"),
      assignmentId,
      studentName,
      note,
      fileName: state.pendingSubmitFile.name,
      fileSize: state.pendingSubmitFile.size,
      fileType: state.pendingSubmitFile.type,
      category: state.pendingSubmitMeta.category,
      duration: state.pendingSubmitMeta.duration,
      fileBlob: state.pendingSubmitFile,
      status: "제출 완료",
      feedback: "",
      submittedAt: Date.now()
    };

    await dbPut(STORES.SUBMISSIONS, subRecord);
    const assign = state.assignments.find((a) => a.id === assignmentId);
    await pushNotification(
      `📥 과제 제출: ${studentName}`,
      `'${assign ? assign.title : "과제"}'에 ${categoryLabel(subRecord.category)} 파일을 제출했어요.`,
      "assignments"
    );

    await loadAllData();
    renderAll();
    closeModal("modalSubmitAssignment");
    showToast("과제가 성공적으로 제출되었어요!");
  });

  // Create Assignment Form
  document.getElementById("formCreateAssignment").addEventListener("submit", async (e) => {
    e.preventDefault();
    const allowedTypes = Array.from(document.querySelectorAll('input[name="allowedTypes"]:checked')).map((c) => c.value);
    if (allowedTypes.length === 0) {
      showToast("최소 1개 이상의 파일 형식을 선택해 주세요.");
      return;
    }

    const subject = document.getElementById("newAssignSubject").value;

    const newAssign = {
      id: uid("assign"),
      title: document.getElementById("newAssignTitle").value.trim(),
      subject,
      dueDate: document.getElementById("newAssignDue").value,
      allowedTypes,
      description: document.getElementById("newAssignDesc").value.trim(),
      createdAt: Date.now()
    };

    await dbPut(STORES.ASSIGNMENTS, newAssign);
    await pushNotification(
      "📝 새 과제가 등록되었어요!",
      `[${newAssign.subject}] ${newAssign.title} (마감: ${newAssign.dueDate})`,
      "assignments"
    );

    e.target.reset();
    await loadAllData();
    renderAll();
    closeModal("modalCreateAssignment");
    showToast("새 과제가 등록되었습니다.");
  });

  // Material File Validation & Upload
  document.getElementById("matFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const valEl = document.getElementById("matFileValidation");
    const btn = document.getElementById("btnConfirmMaterial");
    if (!file) {
      state.pendingMaterialFile = null;
      state.pendingMaterialMeta = null;
      valEl.className = "validation-msg hidden";
      return;
    }
    const res = await validateMediaFile(file, ["video", "image", "pdf"]);
    if (!res.ok) {
      state.pendingMaterialFile = null;
      state.pendingMaterialMeta = null;
      valEl.className = "validation-msg error";
      valEl.textContent = `⚠️ ${res.message}`;
      btn.disabled = true;
    } else {
      state.pendingMaterialFile = file;
      state.pendingMaterialMeta = res;
      valEl.className = "validation-msg ok";
      valEl.textContent = `✅ ${res.message}`;
      btn.disabled = false;
    }
  });

  document.getElementById("formUploadMaterial").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.pendingMaterialFile || !state.pendingMaterialMeta) {
      showToast("유효한 자료 파일을 선택해 주세요.");
      return;
    }

    const subject = document.getElementById("matSubject").value;

    const mat = {
      id: uid("mat"),
      title: document.getElementById("matTitle").value.trim(),
      subject,
      uploader: document.getElementById("matUploader").value.trim() || "선생님",
      description: document.getElementById("matDesc").value.trim(),
      fileName: state.pendingMaterialFile.name,
      fileSize: state.pendingMaterialFile.size,
      category: state.pendingMaterialMeta.category,
      duration: state.pendingMaterialMeta.duration,
      fileBlob: state.pendingMaterialFile,
      createdAt: Date.now()
    };

    await dbPut(STORES.MATERIALS, mat);
    await pushNotification(
      "📚 새 자료가 공유되었어요!",
      `[${mat.subject}] ${mat.title} (${mat.uploader})`,
      "materials"
    );

    e.target.reset();
    state.pendingMaterialFile = null;
    state.pendingMaterialMeta = null;
    await loadAllData();
    renderAll();
    closeModal("modalUploadMaterial");
    showToast("자료가 자료실에 공유되었습니다!");
  });

  // Create Announcement Form
  document.getElementById("formCreateAnnouncement").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ann = {
      id: uid("ann"),
      title: document.getElementById("annTitle").value.trim(),
      priority: document.getElementById("annPriority").value,
      author: document.getElementById("annAuthor").value.trim() || "담임 선생님",
      body: document.getElementById("annBody").value.trim(),
      createdAt: Date.now()
    };

    await dbPut(STORES.ANNOUNCEMENTS, ann);
    await pushNotification(
      ann.priority === "important" ? "📌 중요 알림장" : "📢 새 알림장",
      ann.title,
      "announcements"
    );

    e.target.reset();
    await loadAllData();
    renderAll();
    closeModal("modalCreateAnnouncement");
    showToast("알림장이 등록되었습니다.");
  });

  // Notification Drawer
  document.getElementById("btnNotifDrawer").addEventListener("click", () => {
    renderNotifDrawer();
    document.getElementById("notifDrawer").classList.remove("hidden");
  });
  document.getElementById("btnCloseNotifDrawer").addEventListener("click", () => {
    document.getElementById("notifDrawer").classList.add("hidden");
  });
  document.getElementById("notifBackdrop").addEventListener("click", () => {
    document.getElementById("notifDrawer").classList.add("hidden");
  });
  document.getElementById("btnMarkAllRead").addEventListener("click", async () => {
    for (const n of state.notifications) {
      if (!n.read) {
        n.read = true;
        await dbPut(STORES.NOTIFICATIONS, n);
      }
    }
    renderNotifBadge();
    renderNotifDrawer();
  });

  // Browser Notification Permission
  document.getElementById("btnEnableBrowserNotif").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      showToast("이 브라우저는 데스크톱 알림을 지원하지 않습니다.");
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      showToast("브라우저 알림이 켜졌습니다!");
    } else {
      showToast("브라우저 알림 권한이 허용되지 않았습니다.");
    }
  });
}

// ---------- Wedorang-style Comments & Announcement Confirmation ----------

function getTargetComments(targetKey) {
  return state.comments.filter((c) => c.targetKey === targetKey);
}

function renderCommentsSection(targetType, targetId, { defaultOpen = false } = {}) {
  const targetKey = `${targetType}:${targetId}`;
  const allComments = getTargetComments(targetKey);
  const visibleComments = allComments.filter((c) => {
    if (!c.isSecret) return true;
    if (state.role === "teacher") return true;
    return c.author === state.currentStudent;
  });

  const isOpen = state.openCommentKeys.has(targetKey) || (defaultOpen && !state.openCommentKeys.has(`closed:${targetKey}`));
  const pending = state.pendingCommentFiles.get(targetKey);

  const listHtml =
    visibleComments.length === 0
      ? `<div class="hint">첫 번째 댓글을 남겨보세요! (파일 첨부도 가능해요)</div>`
      : visibleComments
          .map((c) => {
            const isTeacherAuthor = c.authorRole === "teacher";
            const canDelete = state.role === "teacher" || c.author === state.currentStudent;
            const attachHtml = c.fileBlob
              ? `
                <div class="comment-attachment">
                  <span>${categoryLabel(c.category)} <strong>${escapeHtml(c.fileName)}</strong> (${formatBytes(c.fileSize)}${c.duration ? ` · ${formatDuration(c.duration)}` : ""})</span>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-primary btn-sm" onclick="previewCommentFile('${c.id}')">보기</button>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="downloadCommentFile('${c.id}')">저장</button>
                  </div>
                </div>
              `
              : "";

            return `
              <div class="comment-item ${isTeacherAuthor ? "teacher-comment" : ""}">
                <div class="comment-head">
                  <span class="comment-author">
                    ${isTeacherAuthor ? "👩‍🏫" : "🧒"} ${escapeHtml(c.author)}
                    ${c.isSecret ? `<span class="tag tag-amber">🔒 비밀댓글</span>` : ""}
                  </span>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <span class="hint">${formatDateTime(c.createdAt)}</span>
                    ${canDelete ? `<button type="button" class="link-btn" style="color:var(--danger);" onclick="deleteComment('${c.id}', '${targetKey}')">삭제</button>` : ""}
                  </div>
                </div>
                ${c.text ? `<p class="comment-text">${escapeHtml(c.text)}</p>` : ""}
                ${attachHtml}
              </div>
            `;
          })
          .join("");

  const pendingStatusHtml = pending
    ? `<div class="comment-file-status ${pending.ok ? "ok" : "error"}">${pending.ok ? "✅" : "⚠️"} ${escapeHtml(pending.message)}</div>`
    : "";

  return `
    <div class="comments-box">
      <button type="button" class="comments-toggle" onclick="toggleComments('${targetKey}', ${defaultOpen})">
        💬 댓글 ${allComments.length}개 ${isOpen ? "접기 ▲" : "펼치기 ▼"}
      </button>
      ${
        isOpen
          ? `
        <div class="comments-list">${listHtml}</div>
        <form class="comment-form" onsubmit="submitComment(event, '${targetType}', '${targetId}')">
          <div class="comment-form-row">
            <input type="text" name="commentText" placeholder="댓글이나 질문, 확인 메시지를 입력하세요..." />
            <button type="submit" class="btn btn-primary btn-sm" ${pending && !pending.ok ? "disabled" : ""}>등록</button>
          </div>
          <div class="comment-form-row">
            <label class="comment-file-label">
              📎 파일 첨부 (영상 10분↓·사진·PDF)
              <input type="file" accept="video/*,image/*,application/pdf,.pdf" onchange="handleCommentFileSelect(event, '${targetKey}')" />
            </label>
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:0.82rem;color:var(--text-muted);cursor:pointer;">
              <input type="checkbox" name="isSecret" /> 🔒 비밀댓글
            </label>
          </div>
          ${pendingStatusHtml}
        </form>
      `
          : ""
      }
    </div>
  `;
}

window.toggleComments = function (targetKey, defaultOpen) {
  if (defaultOpen) {
    if (state.openCommentKeys.has(`closed:${targetKey}`)) {
      state.openCommentKeys.delete(`closed:${targetKey}`);
      state.openCommentKeys.add(targetKey);
    } else {
      state.openCommentKeys.add(`closed:${targetKey}`);
      state.openCommentKeys.delete(targetKey);
    }
  } else {
    if (state.openCommentKeys.has(targetKey)) {
      state.openCommentKeys.delete(targetKey);
    } else {
      state.openCommentKeys.add(targetKey);
    }
  }
  renderAssignments();
  renderUnitTests();
  renderMaterials();
  renderAnnouncements();
  renderDiscussions();
  renderGroups();
  renderBoardPosts();
  renderAlbum();
  renderRanking();
};

window.handleCommentFileSelect = async function (event, targetKey) {
  const file = event.target.files[0];
  if (!file) {
    state.pendingCommentFiles.delete(targetKey);
    renderAssignments();
    renderMaterials();
    renderAnnouncements();
    return;
  }

  const res = await validateMediaFile(file, ["video", "image", "pdf"]);
  state.pendingCommentFiles.set(targetKey, { ...res, file });

  // Re-render whichever view is open (including submission modal if open)
  const subModalOpen = !document.getElementById("modalSubmissions").classList.contains("hidden");
  if (subModalOpen && targetKey.startsWith("submission:")) {
    const subId = targetKey.split(":")[1];
    const sub = state.submissions.find((s) => s.id === subId);
    if (sub) openSubmissionsModal(sub.assignmentId);
  } else {
    renderAssignments();
    renderMaterials();
    renderAnnouncements();
    renderBoardPosts();
    renderAlbum();
  }
};

window.submitComment = async function (event, targetType, targetId) {
  event.preventDefault();
  const form = event.target;
  const targetKey = `${targetType}:${targetId}`;
  const text = form.commentText.value.trim();
  const isSecret = Boolean(form.isSecret && form.isSecret.checked);
  const pending = state.pendingCommentFiles.get(targetKey);

  if (pending && !pending.ok) {
    showToast("첨부한 파일을 확인해 주세요 (10분 이하 영상, 사진, PDF만 가능).");
    return;
  }

  if (!text && (!pending || !pending.file)) {
    showToast("댓글 내용이나 첨부 파일을 입력해 주세요.");
    return;
  }

  const author = state.role === "teacher" ? "담임 선생님" : state.currentStudent;
  const commentRecord = {
    id: uid("cmt"),
    targetKey,
    targetType,
    targetId,
    author,
    authorRole: state.role,
    text,
    isSecret,
    fileBlob: pending?.file || null,
    fileName: pending?.file ? pending.file.name : "",
    fileSize: pending?.file ? pending.file.size : 0,
    category: pending?.category || "",
    duration: pending?.duration || null,
    createdAt: Date.now()
  };

  await dbPut(STORES.COMMENTS, commentRecord);
  state.pendingCommentFiles.delete(targetKey);
  state.openCommentKeys.add(targetKey);

  const tabMap = {
    assignment: "assignments",
    submission: "assignments",
    unittest: "unittests",
    utsubmission: "unittests",
    material: "materials",
    announcement: "announcements",
    boardpost: "boardposts",
    album: "album"
  };

  await pushNotification(
    `💬 새 댓글 (${author})`,
    `${text ? text.slice(0, 40) : "첨부 파일이 올라왔어요."}${commentRecord.fileBlob ? ` [${categoryLabel(commentRecord.category)}]` : ""}`,
    tabMap[targetType] || "dashboard"
  );

  await loadAllData();
  renderAll();

  if (targetType === "submission") {
    const sub = state.submissions.find((s) => s.id === targetId);
    if (sub) openSubmissionsModal(sub.assignmentId);
  } else if (targetType === "utsubmission") {
    const sub = state.unitTestSubmissions.find((s) => s.id === targetId);
    if (sub) openUtSubmissionsModal(sub.unitTestId);
  }
  showToast("댓글이 등록되었습니다.");
};

window.previewCommentFile = function (commentId) {
  const c = state.comments.find((item) => item.id === commentId);
  if (!c || !c.fileBlob) return;
  renderBlobPreview(`${c.author}님의 첨부 파일`, c.fileBlob, c.fileName, c.category);
};

window.downloadCommentFile = function (commentId) {
  const c = state.comments.find((item) => item.id === commentId);
  if (!c || !c.fileBlob) return;
  downloadBlob(c.fileBlob, c.fileName);
};

window.deleteComment = async function (commentId, targetKey) {
  if (!confirm("이 댓글을 삭제할까요?")) return;
  await dbDelete(STORES.COMMENTS, commentId);
  await loadAllData();
  renderAll();
  if (targetKey.startsWith("submission:")) {
    const subId = targetKey.split(":")[1];
    const sub = state.submissions.find((s) => s.id === subId);
    if (sub) openSubmissionsModal(sub.assignmentId);
  } else if (targetKey.startsWith("utsubmission:")) {
    const subId = targetKey.split(":")[1];
    const sub = state.unitTestSubmissions.find((s) => s.id === subId);
    if (sub) openUtSubmissionsModal(sub.unitTestId);
  }
  showToast("댓글이 삭제되었습니다.");
};

window.toggleAnnouncementAck = async function (annId) {
  const ann = state.announcements.find((a) => a.id === annId);
  if (!ann) return;
  const list = Array.isArray(ann.acknowledgedBy) ? [...ann.acknowledgedBy] : [];
  const idx = list.indexOf(state.currentStudent);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else {
    list.push(state.currentStudent);
  }
  ann.acknowledgedBy = list;
  await dbPut(STORES.ANNOUNCEMENTS, ann);
  renderAnnouncements();
  showToast(idx >= 0 ? "확인을 취소했어요." : "알림장을 확인했어요!");
};

// ---------- Teacher Account Management ----------

function renderAccountManagerList() {
  const list = document.getElementById("accountManagerList");
  list.innerHTML = state.accounts
    .map((acc) => {
      const isTeacherAcc = acc.role === "teacher";
      return `
        <div class="account-row">
          <form class="account-row-form" onsubmit="saveAccountEdit(event, '${acc.id}')">
            <span class="tag ${isTeacherAcc ? "tag-purple" : "tag-blue"}">${isTeacherAcc ? "👩‍🏫 담임" : "🧒 학생"}</span>
            <input type="text" name="name" value="${escapeHtml(acc.name)}" required placeholder="이름" />
            <input type="text" name="username" value="${escapeHtml(acc.username)}" required placeholder="아이디" />
            <input type="text" name="password" value="${escapeHtml(acc.password)}" required placeholder="비밀번호" />
            <button type="submit" class="btn btn-secondary btn-sm">저장</button>
            ${isTeacherAcc ? `<span class="hint" style="text-align:center;">기본</span>` : `<button type="button" class="btn btn-danger btn-sm" onclick="deleteAccount('${acc.id}')">삭제</button>`}
          </form>
        </div>
      `;
    })
    .join("");
}

window.saveAccountEdit = async function (event, accId) {
  event.preventDefault();
  if (state.role !== "teacher") return;
  const form = event.target;
  const name = form.name.value.trim();
  const username = form.username.value.trim();
  const password = form.password.value.trim();

  if (state.accounts.some((a) => a.id !== accId && a.username === username)) {
    showToast("다른 계정에서 이미 사용 중인 아이디입니다.");
    return;
  }

  const acc = state.accounts.find((a) => a.id === accId);
  if (!acc) return;

  acc.name = name;
  acc.username = username;
  acc.password = password;
  await dbPut(STORES.ACCOUNTS, acc);
  await loadAllData();
  renderAll();
  renderAccountManagerList();
  showToast(`${name} 계정이 수정되었습니다.`);
};

window.deleteAccount = async function (accId) {
  if (state.role !== "teacher") return;
  const acc = state.accounts.find((a) => a.id === accId);
  if (!acc || acc.role === "teacher") return;
  if (!confirm(`${acc.name} (${acc.username}) 학생 계정을 삭제할까요?`)) return;

  await dbDelete(STORES.ACCOUNTS, accId);
  await loadAllData();
  renderAccountManagerList();
  showToast("학생 계정이 삭제되었습니다.");
};

// ---------- Student Ranking ----------

const LATE_SUBMISSION_PENALTY = 5;
const MATERIAL_SHARE_BONUS = 5;

function isSubmissionLate(sub, parentItem, isUnitTest) {
  const dueStr = isUnitTest ? parentItem?.date : parentItem?.dueDate;
  if (!dueStr || !sub?.submittedAt) return false;
  const dueEndMs = new Date(`${dueStr}T23:59:59`).getTime();
  return Number.isFinite(dueEndMs) && sub.submittedAt > dueEndMs;
}

function getItemMonth(timestamp, fallbackDateStr) {
  if (Number.isFinite(timestamp)) {
    return new Date(timestamp).getMonth() + 1;
  }
  if (fallbackDateStr) {
    const dt = new Date(`${fallbackDateStr}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) return dt.getMonth() + 1;
  }
  return null;
}

function matchesRankingPeriod(timestamp, fallbackDateStr) {
  if (state.rankingPeriodType === "all") return true;
  const month = getItemMonth(timestamp, fallbackDateStr);
  if (!month) return false;
  if (state.rankingPeriodType === "month") {
    return month === Number(state.rankingMonth);
  }
  if (state.rankingPeriodType === "semester") {
    return state.rankingSemester === "1" ? month >= 1 && month <= 7 : month >= 8 && month <= 12;
  }
  return true;
}

function renderRanking() {
  const container = document.getElementById("rankingList");
  if (!container) return;

  const isUnitTest = state.rankingSource === "unittests";
  const sourceItems = isUnitTest ? state.unitTests : state.assignments;
  const sourceSubs = isUnitTest ? state.unitTestSubmissions : state.submissions;
  const itemKey = isUnitTest ? "unitTestId" : "assignmentId";
  const itemMap = new Map(sourceItems.map((item) => [item.id, item]));

  const targetIds =
    state.rankingCategoryFilter === "all"
      ? null
      : new Set(sourceItems.filter((item) => item.subject === state.rankingCategoryFilter).map((item) => item.id));

  const scopedSubmissions = sourceSubs.filter((s) => {
    if (targetIds && !targetIds.has(s[itemKey])) return false;
    const parent = itemMap.get(s[itemKey]);
    return matchesRankingPeriod(s.submittedAt, isUnitTest ? parent?.date : parent?.dueDate);
  });

  const scopedMaterials = state.materials.filter((m) => {
    if (!isUnitTest && state.rankingCategoryFilter !== "all" && m.subject !== state.rankingCategoryFilter) {
      return false;
    }
    return matchesRankingPeriod(m.createdAt, null);
  });

  const studentNames = new Set(state.accounts.filter((a) => a.role === "student").map((a) => a.name));
  scopedSubmissions.forEach((s) => {
    if (s.studentName) studentNames.add(s.studentName);
  });

  const rows = Array.from(studentNames).map((name) => {
    const subs = scopedSubmissions.filter((s) => s.studentName === name);
    const evaluated = subs.filter((s) => Number.isFinite(s.score));

    let lateCount = 0;
    let latePenalty = 0;
    let adjustedEvalTotal = 0;

    for (const s of evaluated) {
      const parent = itemMap.get(s[itemKey]);
      const late = isSubmissionLate(s, parent, isUnitTest);
      if (late) {
        lateCount += 1;
        latePenalty += LATE_SUBMISSION_PENALTY;
      }
      adjustedEvalTotal += Math.max(0, s.score - (late ? LATE_SUBMISSION_PENALTY : 0));
    }

    const sharedCount = scopedMaterials.filter((m) => m.uploader === name).length;
    const materialBonus = sharedCount * MATERIAL_SHARE_BONUS;

    const totalScore = adjustedEvalTotal + materialBonus;
    const avgScore = evaluated.length > 0 ? Math.round((adjustedEvalTotal / evaluated.length) * 10) / 10 : 0;

    return {
      name,
      submittedCount: subs.length,
      evaluatedCount: evaluated.length,
      lateCount,
      latePenalty,
      sharedCount,
      materialBonus,
      totalScore,
      avgScore
    };
  });

  rows.sort((a, b) => {
    if (state.rankingSort === "avg") {
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    } else {
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
    }
    if (b.submittedCount !== a.submittedCount) return b.submittedCount - a.submittedCount;
    return a.name.localeCompare(b.name, "ko");
  });

  if (rows.length === 0) {
    container.innerHTML = `<div class="empty-state">등록된 학생이 없습니다.</div>`;
    return;
  }

  let currentRank = 1;
  container.innerHTML = rows
    .map((r, idx) => {
      if (idx > 0) {
        const prev = rows[idx - 1];
        const sameMetric =
          state.rankingSort === "avg"
            ? prev.avgScore === r.avgScore && prev.totalScore === r.totalScore
            : prev.totalScore === r.totalScore && prev.avgScore === r.avgScore;
        if (!sameMetric) currentRank = idx + 1;
      }

      const medal = currentRank === 1 ? "🥇" : currentRank === 2 ? "🥈" : currentRank === 3 ? "🥉" : `${currentRank}위`;
      const isMe = state.role === "student" && r.name === state.currentStudent;
      const rowCls = [
        "ranking-row",
        isMe ? "me" : "",
        currentRank === 1 && r.evaluatedCount > 0 ? "top-1" : ""
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <div class="${rowCls}">
          <div class="ranking-rank">${medal}</div>
          <div>
            <div class="ranking-student-name">
              ${escapeHtml(r.name)}
              ${isMe ? `<span class="tag tag-blue">나</span>` : ""}
              ${r.lateCount > 0 ? `<span class="tag tag-red">⏰ 기한초과 ${r.lateCount}건 (-${r.latePenalty}점)</span>` : ""}
              ${r.sharedCount > 0 ? `<span class="tag tag-green">📚 자료공유 ${r.sharedCount}건 (+${r.materialBonus}점)</span>` : ""}
            </div>
            <div class="hint">제출 ${r.submittedCount}건 · 평가 완료 ${r.evaluatedCount}건</div>
          </div>
          <div class="ranking-scores">
            <div class="ranking-score-box">
              <div class="ranking-score-main">${state.rankingSort === "avg" ? `${r.avgScore}점` : `${r.totalScore}점`}</div>
              <div class="hint">${state.rankingSort === "avg" ? `총점 ${r.totalScore}점` : `평균 ${r.avgScore}점`}</div>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

// ---------- Online / Live Discussion Room & BroadcastChannel Sync ----------

const liveChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("classroom_hub_live_sync") : null;

function broadcastLiveSync() {
  if (liveChannel) {
    liveChannel.postMessage({ type: "sync", ts: Date.now() });
  }
}

if (liveChannel) {
  liveChannel.onmessage = async (event) => {
    if (event.data?.type === "sync") {
      await loadAllData();
      renderAll();
    }
  };
}

const DEBATE_STEPS = [
  { value: "problem", label: "❓ 문제상황" },
  { value: "definition", label: "📖 용어정리" },
  { value: "claim", label: "💡 논거" },
  { value: "claimDetail", label: "📝 설명" },
  { value: "evidence", label: "🔎 근거" },
  { value: "summary", label: "✅ 정리" },
  { value: "rebuttal", label: "⚔️ 반론" },
  { value: "counterRebuttal", label: "🛡️ 반론꺾기" },
  { value: "reassertion", label: "🔁 재주장" }
];
const DISCUSSION_MAX_LENGTH = 1000;

function stepBadge(stepValue) {
  const found = DEBATE_STEPS.find((s) => s.value === stepValue);
  if (!found) return "";
  return `<span class="tag tag-purple">${found.label}</span>`;
}

function stanceBadge(stance) {
  if (stance === "pro") return `<span class="tag tag-blue">👍 찬성</span>`;
  if (stance === "con") return `<span class="tag tag-red">👎 반대</span>`;
  return `<span class="tag tag-gray">💬 자유</span>`;
}

function renderDiscussions() {
  const roomsList = document.getElementById("discussionRoomsList");
  const roomView = document.getElementById("discussionRoomView");
  if (!roomsList || !roomView) return;

  if (state.discussions.length === 0) {
    roomsList.innerHTML = `<div class="hint">열린 토론방이 없습니다.</div>`;
    roomView.innerHTML = `<div class="empty-state">선생님이 새 토론방을 열면 이곳에서 친구들과 토론할 수 있어요.</div>`;
    return;
  }

  roomsList.innerHTML = state.discussions
    .map((r) => {
      const msgCount = state.discussionMessages.filter((m) => m.discussionId === r.id).length;
      const isActive = r.id === state.activeDiscussionId;
      return `
        <button type="button" class="discussion-room-btn ${isActive ? "active" : ""}" onclick="selectDiscussionRoom('${r.id}')">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span class="tag ${r.isOpen ? "tag-green" : "tag-gray"}">${r.isOpen ? "진행 중" : "마감"}</span>
            <span class="hint">의견 ${msgCount}개</span>
          </div>
          <strong style="font-size:0.93rem;">${escapeHtml(r.title)}</strong>
          <span class="hint">${r.mode === "debate" ? "찬반 토론" : "자유 토론"}</span>
        </button>
      `;
    })
    .join("");

  const activeRoom = state.discussions.find((r) => r.id === state.activeDiscussionId) || state.discussions[0];
  state.activeDiscussionId = activeRoom.id;

  const allMsgs = state.discussionMessages.filter((m) => m.discussionId === activeRoom.id);
  const proCount = allMsgs.filter((m) => m.stance === "pro").length;
  const conCount = allMsgs.filter((m) => m.stance === "con").length;
  const debateTotal = proCount + conCount;
  const proPct = debateTotal > 0 ? Math.round((proCount / debateTotal) * 100) : 50;
  const conPct = debateTotal > 0 ? 100 - proPct : 50;

  const filteredMsgs = allMsgs.filter((m) => {
    const matchStance = state.discussionStanceFilter === "all" || m.stance === state.discussionStanceFilter;
    const matchStep = state.discussionStepFilter === "all" || m.step === state.discussionStepFilter;
    return matchStance && matchStep;
  });

  const ratioHtml =
    activeRoom.mode === "debate"
      ? `
        <div>
          <div style="display:flex;justify-content:space-between;font-size:0.84rem;font-weight:700;">
            <span style="color:var(--primary);">👍 찬성 ${proCount} (${debateTotal ? proPct : 0}%)</span>
            <span style="color:var(--danger);">👎 반대 ${conCount} (${debateTotal ? conPct : 0}%)</span>
          </div>
          <div class="debate-ratio-bar">
            <div class="debate-ratio-pro" style="width:${debateTotal ? proPct : 50}%"></div>
            <div class="debate-ratio-con" style="width:${debateTotal ? conPct : 50}%"></div>
          </div>
        </div>
      `
      : "";

  const feedHtml =
    filteredMsgs.length === 0
      ? `<div class="empty-state">아직 등록된 의견이 없습니다. 첫 의견을 남겨보세요!</div>`
      : filteredMsgs
          .map((m) => {
            const isMine = state.currentUser && m.author === state.currentUser.name;
            const cls = ["disc-msg", isMine ? "mine" : "", m.authorRole === "teacher" ? "teacher" : ""]
              .filter(Boolean)
              .join(" ");
            const attachHtml = m.fileBlob
              ? `
                <div class="comment-attachment">
                  <span>${categoryLabel(m.category)} <strong>${escapeHtml(m.fileName)}</strong> (${formatBytes(m.fileSize)})</span>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-primary btn-sm" onclick="previewDiscussionFile('${m.id}')">보기</button>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="downloadDiscussionFile('${m.id}')">저장</button>
                  </div>
                </div>
              `
              : "";
            return `
              <div class="${cls}">
                <div class="comment-head">
                  <span class="comment-author">
                    ${m.authorRole === "teacher" ? "👩‍🏫" : "🧒"} ${escapeHtml(m.author)}
                    ${stanceBadge(m.stance)}
                    ${stepBadge(m.step)}
                  </span>
                  <span class="hint">${formatDateTime(m.createdAt)}</span>
                </div>
                ${m.text ? `<p class="comment-text">${escapeHtml(m.text)}</p>` : ""}
                ${attachHtml}
              </div>
            `;
          })
          .join("");

  const pending = state.pendingDiscussionFile;
  const pendingStatus = pending
    ? `<div class="comment-file-status ${pending.ok ? "ok" : "error"}">${pending.ok ? "✅" : "⚠️"} ${escapeHtml(pending.message)}</div>`
    : "";

  roomView.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
      <div>
        <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;">
          <span class="tag ${activeRoom.isOpen ? "tag-green" : "tag-gray"}">${activeRoom.isOpen ? "진행 중" : "토론 마감"}</span>
          <span class="tag tag-purple">${activeRoom.mode === "debate" ? "찬반 토론" : "자유 토론"}</span>
        </div>
        <h3 style="margin:0 0 4px;">${escapeHtml(activeRoom.title)}</h3>
        <p class="hint" style="margin:0;">${escapeHtml(activeRoom.description)}</p>
      </div>
      ${
        state.role === "teacher"
          ? `
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="toggleDiscussionOpen('${activeRoom.id}')">${activeRoom.isOpen ? "토론 마감" : "다시 열기"}</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteDiscussionRoom('${activeRoom.id}')">삭제</button>
        </div>
      `
          : ""
      }
    </div>

    ${ratioHtml}

    <div class="filter-pills">
      <button type="button" class="pill ${state.discussionStanceFilter === "all" ? "active" : ""}" onclick="setDiscussionFilter('all')">전체</button>
      ${activeRoom.mode === "debate" ? `<button type="button" class="pill ${state.discussionStanceFilter === "pro" ? "active" : ""}" onclick="setDiscussionFilter('pro')">👍 찬성</button>` : ""}
      ${activeRoom.mode === "debate" ? `<button type="button" class="pill ${state.discussionStanceFilter === "con" ? "active" : ""}" onclick="setDiscussionFilter('con')">👎 반대</button>` : ""}
      <button type="button" class="pill ${state.discussionStanceFilter === "free" ? "active" : ""}" onclick="setDiscussionFilter('free')">💬 자유 의견</button>
    </div>

    <div class="filter-pills">
      <button type="button" class="pill ${state.discussionStepFilter === "all" ? "active" : ""}" onclick="setDiscussionStepFilter('all')">전체 단계</button>
      ${DEBATE_STEPS.map(
        (s) =>
          `<button type="button" class="pill ${state.discussionStepFilter === s.value ? "active" : ""}" onclick="setDiscussionStepFilter('${s.value}')">${s.label}</button>`
      ).join("")}
    </div>

    <div class="discussion-feed" id="discussionFeed">${feedHtml}</div>

    ${
      activeRoom.isOpen
        ? `
      <form class="comment-form" onsubmit="submitDiscussionMessage(event, '${activeRoom.id}')">
        <div class="comment-form-row">
          ${
            activeRoom.mode === "debate"
              ? `
            <select name="stance" class="select-input">
              <option value="pro">👍 찬성</option>
              <option value="con">👎 반대</option>
              <option value="free">💬 자유 의견</option>
            </select>
          `
              : `<input type="hidden" name="stance" value="free" />`
          }
          <select name="step" class="select-input">
            ${DEBATE_STEPS.map((s) => `<option value="${s.value}">${s.label}</option>`).join("")}
          </select>
          <span class="hint" id="discussionCharCounter">0 / ${DISCUSSION_MAX_LENGTH}자</span>
        </div>
        <div class="comment-form-row">
          <textarea name="msgText" rows="3" maxlength="${DISCUSSION_MAX_LENGTH}" class="discussion-textarea" placeholder="토론 의견을 입력해 주세요 (최대 ${DISCUSSION_MAX_LENGTH}자)..." oninput="updateDiscussionCharCount(this)"></textarea>
          <button type="submit" class="btn btn-primary btn-sm" ${pending && !pending.ok ? "disabled" : ""}>보내기</button>
        </div>
        <div class="comment-form-row">
          <label class="comment-file-label">
            📎 근거 자료 첨부 (영상 10분↓·사진·PDF)
            <input type="file" accept="video/*,image/*,application/pdf,.pdf" onchange="handleDiscussionFileSelect(event)" />
          </label>
        </div>
        ${pendingStatus}
      </form>
    `
        : `<div class="info-box">마감된 토론방입니다. (선생님이 다시 열면 의견을 남길 수 있어요)</div>`
    }
  `;

  const feedEl = document.getElementById("discussionFeed");
  if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;
}

window.selectDiscussionRoom = function (roomId) {
  state.activeDiscussionId = roomId;
  state.discussionStanceFilter = "all";
  state.discussionStepFilter = "all";
  renderDiscussions();
};

window.setDiscussionFilter = function (stance) {
  state.discussionStanceFilter = stance;
  renderDiscussions();
};

window.setDiscussionStepFilter = function (step) {
  state.discussionStepFilter = step;
  renderDiscussions();
};

window.updateDiscussionCharCount = function (el) {
  const counter = document.getElementById("discussionCharCounter");
  if (!counter) return;
  const len = el.value.length;
  counter.textContent = `${len} / ${DISCUSSION_MAX_LENGTH}자`;
};

window.handleDiscussionFileSelect = async function (event) {
  const file = event.target.files[0];
  if (!file) {
    state.pendingDiscussionFile = null;
    renderDiscussions();
    return;
  }
  const res = await validateMediaFile(file, ["video", "image", "pdf"]);
  state.pendingDiscussionFile = { ...res, file };
  renderDiscussions();
};

window.submitDiscussionMessage = async function (event, discussionId) {
  event.preventDefault();
  const form = event.target;
  const text = form.msgText.value.trim();
  const stance = form.stance ? form.stance.value : "free";
  const step = form.step ? form.step.value : "claim";
  const pending = state.pendingDiscussionFile;

  if (text.length > DISCUSSION_MAX_LENGTH) {
    showToast(`토론 의견은 최대 ${DISCUSSION_MAX_LENGTH}자까지 입력할 수 있습니다.`);
    return;
  }
  if (pending && !pending.ok) {
    showToast("첨부 파일을 확인해 주세요 (10분 이하 영상, 사진, PDF).");
    return;
  }
  if (!text && (!pending || !pending.file)) {
    showToast("의견이나 첨부 파일을 입력해 주세요.");
    return;
  }

  const author = state.currentUser ? state.currentUser.name : state.currentStudent || "익명";
  const msg = {
    id: uid("dmsg"),
    discussionId,
    author,
    authorRole: state.role,
    stance,
    step,
    text,
    fileBlob: pending?.file || null,
    fileName: pending?.file ? pending.file.name : "",
    fileSize: pending?.file ? pending.file.size : 0,
    category: pending?.category || "",
    duration: pending?.duration || null,
    createdAt: Date.now()
  };

  await dbPut(STORES.DISCUSSION_MESSAGES, msg);
  state.pendingDiscussionFile = null;
  broadcastLiveSync();
  await loadAllData();
  renderDiscussions();
};

window.previewDiscussionFile = function (msgId) {
  const m = state.discussionMessages.find((item) => item.id === msgId);
  if (!m || !m.fileBlob) return;
  renderBlobPreview(`${m.author}님의 토론 자료`, m.fileBlob, m.fileName, m.category);
};

window.downloadDiscussionFile = function (msgId) {
  const m = state.discussionMessages.find((item) => item.id === msgId);
  if (!m || !m.fileBlob) return;
  downloadBlob(m.fileBlob, m.fileName);
};

window.toggleDiscussionOpen = async function (roomId) {
  if (state.role !== "teacher") return;
  const room = state.discussions.find((r) => r.id === roomId);
  if (!room) return;
  room.isOpen = !room.isOpen;
  await dbPut(STORES.DISCUSSIONS, room);
  broadcastLiveSync();
  await loadAllData();
  renderDiscussions();
  showToast(room.isOpen ? "토론방을 다시 열었습니다." : "토론방을 마감했습니다.");
};

window.deleteDiscussionRoom = async function (roomId) {
  if (state.role !== "teacher") return;
  if (!confirm("이 토론방과 모든 토론 내용을 삭제할까요?")) return;
  await dbDelete(STORES.DISCUSSIONS, roomId);
  const msgs = state.discussionMessages.filter((m) => m.discussionId === roomId);
  for (const m of msgs) {
    await dbDelete(STORES.DISCUSSION_MESSAGES, m.id);
  }
  if (state.activeDiscussionId === roomId) state.activeDiscussionId = null;
  broadcastLiveSync();
  await loadAllData();
  renderDiscussions();
  showToast("토론방이 삭제되었습니다.");
};

// ---------- Group Meeting Chat ----------

function getVisibleGroups() {
  if (state.role === "teacher") return state.groups;
  return state.groups.filter((g) => Array.isArray(g.members) && g.members.includes(state.currentStudent));
}

function renderGroups() {
  const listEl = document.getElementById("groupsList");
  const viewEl = document.getElementById("groupChatView");
  if (!listEl || !viewEl) return;

  const visibleGroups = getVisibleGroups();
  if (visibleGroups.length === 0) {
    listEl.innerHTML = `<div class="hint">배정된 모둠이 없습니다.</div>`;
    viewEl.innerHTML = `<div class="empty-state">담임 선생님이 모둠을 배정하면 이곳에서 모둠원들과 실시간 회의를 할 수 있어요.</div>`;
    return;
  }

  if (!visibleGroups.some((g) => g.id === state.activeGroupId)) {
    state.activeGroupId = visibleGroups[0].id;
  }

  listEl.innerHTML = visibleGroups
    .map((g) => {
      const msgCount = state.groupMessages.filter((m) => m.groupId === g.id).length;
      const isActive = g.id === state.activeGroupId;
      return `
        <button type="button" class="discussion-room-btn ${isActive ? "active" : ""}" onclick="selectGroupRoom('${g.id}')">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:0.95rem;">${escapeHtml(g.name)}</strong>
            <span class="hint">대화 ${msgCount}</span>
          </div>
          <span class="hint">${escapeHtml(g.topic)}</span>
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:2px;">
            ${(g.members || []).map((m) => `<span class="tag tag-blue">${escapeHtml(m)}</span>`).join("")}
          </div>
        </button>
      `;
    })
    .join("");

  const activeGroup = visibleGroups.find((g) => g.id === state.activeGroupId) || visibleGroups[0];
  const msgs = state.groupMessages.filter((m) => m.groupId === activeGroup.id);

  const feedHtml =
    msgs.length === 0
      ? `<div class="empty-state">아직 대화가 없습니다. 모둠원들에게 첫 인사를 건네보세요!</div>`
      : msgs
          .map((m) => {
            const isMine = state.currentUser && m.author === state.currentUser.name;
            const cls = ["chat-bubble", isMine ? "mine" : "", m.authorRole === "teacher" ? "teacher" : ""]
              .filter(Boolean)
              .join(" ");
            const attachHtml = m.fileBlob
              ? `
                <div class="comment-attachment">
                  <span>${categoryLabel(m.category)} <strong>${escapeHtml(m.fileName)}</strong> (${formatBytes(m.fileSize)})</span>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-primary btn-sm" onclick="previewGroupFile('${m.id}')">보기</button>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="downloadGroupFile('${m.id}')">저장</button>
                  </div>
                </div>
              `
              : "";
            return `
              <div class="${cls}">
                <div class="comment-head">
                  <span class="comment-author">${m.authorRole === "teacher" ? "👩‍🏫" : "🧒"} ${escapeHtml(m.author)}</span>
                  <span class="hint">${formatDateTime(m.createdAt)}</span>
                </div>
                ${m.text ? `<p class="comment-text">${escapeHtml(m.text)}</p>` : ""}
                ${attachHtml}
              </div>
            `;
          })
          .join("");

  const pending = state.pendingGroupFile;
  const pendingStatus = pending
    ? `<div class="comment-file-status ${pending.ok ? "ok" : "error"}">${pending.ok ? "✅" : "⚠️"} ${escapeHtml(pending.message)}</div>`
    : "";

  viewEl.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
      <div>
        <h3 style="margin:0 0 4px;">${escapeHtml(activeGroup.name)} · ${escapeHtml(activeGroup.topic)}</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <span class="hint">모둠원:</span>
          ${(activeGroup.members || []).map((m) => `<span class="tag tag-blue">${escapeHtml(m)}</span>`).join("")}
        </div>
      </div>
      ${state.role === "teacher" ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteGroupRoom('${activeGroup.id}')">모둠 삭제</button>` : ""}
    </div>

    <div class="group-memo-box">
      <strong style="font-size:0.86rem;">📌 모둠 회의 메모 · 역할 정리</strong>
      <form class="group-memo-form" onsubmit="saveGroupMemo(event, '${activeGroup.id}')">
        <input type="text" name="memo" value="${escapeHtml(activeGroup.memo || "")}" placeholder="회의에서 결정한 역할이나 준비물을 적어두세요..." />
        <button type="submit" class="btn btn-secondary btn-sm">메모 저장</button>
      </form>
    </div>

    <div class="discussion-feed" id="groupChatFeed">${feedHtml}</div>

    <form class="comment-form" onsubmit="submitGroupMessage(event, '${activeGroup.id}')">
      <div class="comment-form-row">
        <input type="text" name="chatText" placeholder="모둠 친구들에게 보낼 메시지를 입력하세요..." />
        <button type="submit" class="btn btn-primary btn-sm" ${pending && !pending.ok ? "disabled" : ""}>전송</button>
      </div>
      <div class="comment-form-row">
        <label class="comment-file-label">
          📎 파일 공유 (영상 10분↓·사진·PDF)
          <input type="file" accept="video/*,image/*,application/pdf,.pdf" onchange="handleGroupFileSelect(event)" />
        </label>
      </div>
      ${pendingStatus}
    </form>
  `;

  const feedEl = document.getElementById("groupChatFeed");
  if (feedEl) feedEl.scrollTop = feedEl.scrollHeight;
}

window.selectGroupRoom = function (groupId) {
  state.activeGroupId = groupId;
  renderGroups();
};

window.saveGroupMemo = async function (event, groupId) {
  event.preventDefault();
  const group = state.groups.find((g) => g.id === groupId);
  if (!group) return;
  group.memo = event.target.memo.value.trim();
  await dbPut(STORES.GROUPS, group);
  broadcastLiveSync();
  await loadAllData();
  renderGroups();
  showToast("회의 메모가 저장되었습니다.");
};

window.handleGroupFileSelect = async function (event) {
  const file = event.target.files[0];
  if (!file) {
    state.pendingGroupFile = null;
    renderGroups();
    return;
  }
  const res = await validateMediaFile(file, ["video", "image", "pdf"]);
  state.pendingGroupFile = { ...res, file };
  renderGroups();
};

window.submitGroupMessage = async function (event, groupId) {
  event.preventDefault();
  const form = event.target;
  const text = form.chatText.value.trim();
  const pending = state.pendingGroupFile;

  if (pending && !pending.ok) {
    showToast("첨부 파일을 확인해 주세요 (10분 이하 영상, 사진, PDF).");
    return;
  }
  if (!text && (!pending || !pending.file)) {
    showToast("메시지나 첨부 파일을 입력해 주세요.");
    return;
  }

  const author = state.currentUser ? state.currentUser.name : state.currentStudent || "익명";
  const msg = {
    id: uid("gmsg"),
    groupId,
    author,
    authorRole: state.role,
    text,
    fileBlob: pending?.file || null,
    fileName: pending?.file ? pending.file.name : "",
    fileSize: pending?.file ? pending.file.size : 0,
    category: pending?.category || "",
    duration: pending?.duration || null,
    createdAt: Date.now()
  };

  await dbPut(STORES.GROUP_MESSAGES, msg);
  state.pendingGroupFile = null;
  broadcastLiveSync();
  await loadAllData();
  renderGroups();
};

window.previewGroupFile = function (msgId) {
  const m = state.groupMessages.find((item) => item.id === msgId);
  if (!m || !m.fileBlob) return;
  renderBlobPreview(`${m.author}님의 모둠 자료`, m.fileBlob, m.fileName, m.category);
};

window.downloadGroupFile = function (msgId) {
  const m = state.groupMessages.find((item) => item.id === msgId);
  if (!m || !m.fileBlob) return;
  downloadBlob(m.fileBlob, m.fileName);
};

window.deleteGroupRoom = async function (groupId) {
  if (state.role !== "teacher") return;
  if (!confirm("이 모둠과 대화 내역을 삭제할까요?")) return;
  await dbDelete(STORES.GROUPS, groupId);
  const msgs = state.groupMessages.filter((m) => m.groupId === groupId);
  for (const m of msgs) {
    await dbDelete(STORES.GROUP_MESSAGES, m.id);
  }
  if (state.activeGroupId === groupId) state.activeGroupId = null;
  broadcastLiveSync();
  await loadAllData();
  renderGroups();
  showToast("모둠이 삭제되었습니다.");
};

// ---------- Whiteboard / Chalkboard (판서칠판) ----------

const boardState = {
  tool: "pen", // "pen" | "eraser"
  color: "#1e293b",
  size: 4,
  bg: "white",
  drawing: false,
  undoStack: [],
  initialized: false
};

function getBoardPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY
  };
}

function pushBoardUndo(canvas) {
  const ctx = canvas.getContext("2d");
  boardState.undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (boardState.undoStack.length > 25) {
    boardState.undoStack.shift();
  }
}

async function saveBoardSnapshot(canvas) {
  try {
    await dbPut(STORES.META, { key: "board_drawing_v1", value: canvas.toDataURL("image/png"), bg: boardState.bg });
  } catch {
    // Ignore storage quota issues for temporary snapshot
  }
}

async function restoreBoardSnapshot(canvas) {
  try {
    const saved = await dbGet(STORES.META, "board_drawing_v1");
    if (saved?.bg) {
      boardState.bg = saved.bg;
      document.getElementById("boardBgSelect").value = saved.bg;
      applyBoardBackground(saved.bg);
    }
    if (saved?.value) {
      const img = new Image();
      img.onload = () => {
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
      };
      img.src = saved.value;
    }
  } catch {
    // Ignore restore errors
  }
}

function applyBoardBackground(bg) {
  boardState.bg = bg;
  const wrap = document.querySelector(".board-canvas-wrap");
  if (!wrap) return;
  wrap.classList.remove("bg-white", "bg-chalk", "bg-grid");
  wrap.classList.add(`bg-${bg}`);
}

function exportBoardAsBlob(canvas) {
  const off = document.createElement("canvas");
  off.width = canvas.width;
  off.height = canvas.height;
  const ctx = off.getContext("2d");

  if (boardState.bg === "chalk") {
    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, off.width, off.height);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, off.width, off.height);
    if (boardState.bg === "grid") {
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      for (let x = 0; x <= off.width; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, off.height);
        ctx.stroke();
      }
      for (let y = 0; y <= off.height; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(off.width, y);
        ctx.stroke();
      }
    }
  }

  ctx.drawImage(canvas, 0, 0);
  return new Promise((resolve) => off.toBlob(resolve, "image/png"));
}

function initWhiteboard() {
  if (boardState.initialized) return;
  const canvas = document.getElementById("boardCanvas");
  if (!canvas) return;
  boardState.initialized = true;

  const ctx = canvas.getContext("2d");
  applyBoardBackground(boardState.bg);
  restoreBoardSnapshot(canvas);

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pushBoardUndo(canvas);
    boardState.drawing = true;
    const pt = getBoardPoint(canvas, e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (boardState.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = boardState.size * 3;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = boardState.color;
      ctx.lineWidth = boardState.size;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!boardState.drawing) return;
    const pt = getBoardPoint(canvas, e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  });

  const finishStroke = () => {
    if (!boardState.drawing) return;
    boardState.drawing = false;
    ctx.closePath();
    ctx.globalCompositeOperation = "source-over";
    saveBoardSnapshot(canvas);
  };
  canvas.addEventListener("pointerup", finishStroke);
  canvas.addEventListener("pointercancel", finishStroke);

  // Controls
  document.getElementById("btnToolPen").addEventListener("click", () => {
    boardState.tool = "pen";
    document.getElementById("btnToolPen").classList.add("active");
    document.getElementById("btnToolEraser").classList.remove("active");
  });

  document.getElementById("btnToolEraser").addEventListener("click", () => {
    boardState.tool = "eraser";
    document.getElementById("btnToolEraser").classList.add("active");
    document.getElementById("btnToolPen").classList.remove("active");
  });

  document.querySelectorAll(".color-dot").forEach((dot) => {
    dot.addEventListener("click", () => {
      boardState.color = dot.dataset.color;
      boardState.tool = "pen";
      document.getElementById("btnToolPen").classList.add("active");
      document.getElementById("btnToolEraser").classList.remove("active");
      document.getElementById("boardCustomColor").value = dot.dataset.color;
      document.querySelectorAll(".color-dot").forEach((d) => d.classList.remove("active"));
      dot.classList.add("active");
    });
  });

  document.getElementById("boardCustomColor").addEventListener("input", (e) => {
    boardState.color = e.target.value;
    boardState.tool = "pen";
    document.getElementById("btnToolPen").classList.add("active");
    document.getElementById("btnToolEraser").classList.remove("active");
    document.querySelectorAll(".color-dot").forEach((d) => d.classList.remove("active"));
  });

  document.getElementById("boardPenSize").addEventListener("input", (e) => {
    boardState.size = Number(e.target.value);
    document.getElementById("boardPenSizeLabel").textContent = `${boardState.size}px`;
  });

  document.getElementById("boardBgSelect").addEventListener("change", (e) => {
    const bg = e.target.value;
    applyBoardBackground(bg);
    if (bg === "chalk" && boardState.color === "#1e293b") {
      boardState.color = "#ffffff";
      document.querySelectorAll(".color-dot").forEach((d) => d.classList.toggle("active", d.dataset.color === "#ffffff"));
    } else if (bg !== "chalk" && boardState.color === "#ffffff") {
      boardState.color = "#1e293b";
      document.querySelectorAll(".color-dot").forEach((d) => d.classList.toggle("active", d.dataset.color === "#1e293b"));
    }
    saveBoardSnapshot(canvas);
  });

  document.getElementById("btnBoardUndo").addEventListener("click", () => {
    if (boardState.undoStack.length === 0) {
      showToast("더 이상 되돌릴 내용이 없습니다.");
      return;
    }
    const prev = boardState.undoStack.pop();
    ctx.globalCompositeOperation = "source-over";
    ctx.putImageData(prev, 0, 0);
    saveBoardSnapshot(canvas);
  });

  document.getElementById("btnBoardClear").addEventListener("click", () => {
    if (!confirm("판서 내용을 모두 지울까요?")) return;
    pushBoardUndo(canvas);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    saveBoardSnapshot(canvas);
  });

  document.getElementById("btnBoardDownload").addEventListener("click", async () => {
    const blob = await exportBoardAsBlob(canvas);
    if (!blob) return;
    const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
    downloadBlob(blob, `판서_${stamp}.png`);
  });

  document.getElementById("btnBoardShareMaterial").addEventListener("click", async () => {
    const blob = await exportBoardAsBlob(canvas);
    if (!blob) return;
    const author = state.currentUser ? state.currentUser.name : "담임 선생님";
    const stamp = new Date().toLocaleString("ko-KR");
    const mat = {
      id: uid("mat"),
      title: `판서 노트 (${stamp})`,
      subject: "학급안내",
      uploader: author,
      description: "판서칠판에서 공유한 필기 이미지입니다.",
      fileName: `판서_${Date.now()}.png`,
      fileSize: blob.size,
      category: "image",
      duration: null,
      fileBlob: blob,
      createdAt: Date.now()
    };
    await dbPut(STORES.MATERIALS, mat);
    await pushNotification("🖍️ 새 판서 노트가 자료실에 공유되었어요!", mat.title, "materials");
    broadcastLiveSync();
    await loadAllData();
    renderAll();
    showToast("판서 이미지가 자료실에 공유되었습니다!");
  });
}

initWhiteboard();

// ---------- Dynamic 15-Category Management ----------

function getActiveCategories() {
  const seen = new Set();
  return state.categories
    .map((c) => (c || "").trim())
    .filter((c) => {
      if (!c || seen.has(c)) return false;
      seen.add(c);
      return true;
    });
}

function getActiveUnitSubcategories() {
  const seen = new Set();
  return state.unitSubcategories
    .map((c) => (c || "").trim())
    .filter((c) => {
      if (!c || seen.has(c)) return false;
      seen.add(c);
      return true;
    });
}

function renderSubFilterBar(elId, isVisible, activeSub, onClickFnName, subCats) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!isVisible) {
    el.classList.add("hidden");
    el.innerHTML = "";
    return;
  }
  el.classList.remove("hidden");
  el.innerHTML = [
    `<span class="hint" style="margin-right:4px;">📝 단원평가 과목:</span>`,
    `<button type="button" class="pill ${activeSub === "all" ? "active" : ""}" onclick="${onClickFnName}('all')">전체</button>`,
    ...subCats.map(
      (s) =>
        `<button type="button" class="pill ${activeSub === s ? "active" : ""}" onclick="${onClickFnName}('${escapeHtml(s)}')">${escapeHtml(s)}</button>`
    )
  ].join("");
}

function renderCategoriesUI() {
  const activeCats = getActiveCategories();
  const activeUnitSubs = getActiveUnitSubcategories();

  // 1. 과제방 필터 필
  const assignFilter = document.getElementById("assignmentSubjectFilter");
  if (assignFilter) {
    if (state.subjectFilter !== "all" && !activeCats.includes(state.subjectFilter)) {
      state.subjectFilter = "all";
    }
    assignFilter.innerHTML = [
      `<button type="button" class="pill ${state.subjectFilter === "all" ? "active" : ""}" onclick="setAssignmentCategory('all')">전체</button>`,
      ...activeCats.map(
        (c) =>
          `<button type="button" class="pill ${state.subjectFilter === c ? "active" : ""}" onclick="setAssignmentCategory('${escapeHtml(c)}')">${escapeHtml(c)}</button>`
      )
    ].join("");
  }

  // 1-1. 독립 단원평가 탭 과목 필터 필 (최대 5개)
  const utFilter = document.getElementById("unitTestSubjectFilter");
  if (utFilter) {
    if (state.unitTestSubjectFilter !== "all" && !activeUnitSubs.includes(state.unitTestSubjectFilter)) {
      state.unitTestSubjectFilter = "all";
    }
    utFilter.innerHTML = [
      `<button type="button" class="pill ${state.unitTestSubjectFilter === "all" ? "active" : ""}" onclick="setUnitTestSubject('all')">전체</button>`,
      ...activeUnitSubs.map(
        (s) =>
          `<button type="button" class="pill ${state.unitTestSubjectFilter === s ? "active" : ""}" onclick="setUnitTestSubject('${escapeHtml(s)}')">${escapeHtml(s)}</button>`
      )
    ].join("");
  }

  // 2. 자료실 필터 필
  const matFilter = document.getElementById("materialCategoryFilter");
  if (matFilter) {
    if (state.materialCategoryFilter !== "all" && !activeCats.includes(state.materialCategoryFilter)) {
      state.materialCategoryFilter = "all";
    }
    matFilter.innerHTML = [
      `<button type="button" class="pill ${state.materialCategoryFilter === "all" ? "active" : ""}" onclick="setMaterialCategory('all')">전체</button>`,
      ...activeCats.map(
        (c) =>
          `<button type="button" class="pill ${state.materialCategoryFilter === c ? "active" : ""}" onclick="setMaterialCategory('${escapeHtml(c)}')">${escapeHtml(c)}</button>`
      )
    ].join("");
  }

  // 2-1. 순위 탭 카테고리 필터 필 (과제방 기준 vs 단원평가 기준)
  const rankFilter = document.getElementById("rankingCategoryFilter");
  if (rankFilter) {
    const rankCats = state.rankingSource === "unittests" ? activeUnitSubs : activeCats;
    if (state.rankingCategoryFilter !== "all" && !rankCats.includes(state.rankingCategoryFilter)) {
      state.rankingCategoryFilter = "all";
    }
    rankFilter.innerHTML = [
      `<button type="button" class="pill ${state.rankingCategoryFilter === "all" ? "active" : ""}" onclick="setRankingCategory('all')">전체</button>`,
      ...rankCats.map(
        (c) =>
          `<button type="button" class="pill ${state.rankingCategoryFilter === c ? "active" : ""}" onclick="setRankingCategory('${escapeHtml(c)}')">${escapeHtml(c)}</button>`
      )
    ].join("");
  }

  // 3. 과제 등록, 자료 공유, 단원평가 등록 모달 셀렉트 박스
  const optionsHtml = activeCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  const subOptionsHtml = activeUnitSubs.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");

  const newAssignSelect = document.getElementById("newAssignSubject");
  if (newAssignSelect) newAssignSelect.innerHTML = optionsHtml;

  const matSelect = document.getElementById("matSubject");
  if (matSelect) matSelect.innerHTML = optionsHtml;

  const newUtSelect = document.getElementById("newUtSubject");
  if (newUtSelect) newUtSelect.innerHTML = subOptionsHtml;
}

window.setAssignmentCategory = function (cat) {
  state.subjectFilter = cat;
  renderCategoriesUI();
  renderAssignments();
};

window.setUnitTestSubject = function (sub) {
  state.unitTestSubjectFilter = sub;
  renderCategoriesUI();
  renderUnitTests();
};

window.setMaterialCategory = function (cat) {
  state.materialCategoryFilter = cat;
  renderCategoriesUI();
  renderMaterials();
};

window.setRankingCategory = function (cat) {
  state.rankingCategoryFilter = cat;
  renderCategoriesUI();
  renderRanking();
};

function openCategoryManagerModal() {
  if (state.role !== "teacher") return;
  const grid = document.getElementById("categorySlotsGrid");
  grid.innerHTML = Array.from({ length: TOTAL_CATEGORY_SLOTS }, (_, idx) => {
    const isCore = idx < CORE_CATEGORIES.length;
    const val = state.categories[idx] || "";
    return `
      <div class="form-group">
        <label>${idx + 1}번 ${isCore ? '<span class="tag tag-blue">기본</span>' : '<span class="tag tag-amber">선택 변경</span>'}</label>
        <input type="text" name="categorySlot" value="${escapeHtml(val)}" placeholder="${isCore ? CORE_CATEGORIES[idx] : "원하는 카테고리 입력 (선택)"}" />
      </div>
    `;
  }).join("");

  const subGrid = document.getElementById("unitSubSlotsGrid");
  if (subGrid) {
    subGrid.innerHTML = Array.from({ length: TOTAL_UNIT_SUB_SLOTS }, (_, idx) => {
      const isCore = idx < CORE_UNIT_SUBCATEGORIES.length;
      const val = state.unitSubcategories[idx] || "";
      return `
        <div class="form-group">
          <label>단원평가 ${idx + 1}번 ${isCore ? '<span class="tag tag-blue">기본</span>' : '<span class="tag tag-amber">선택 변경</span>'}</label>
          <input type="text" name="unitSubSlot" value="${escapeHtml(val)}" placeholder="${isCore ? CORE_UNIT_SUBCATEGORIES[idx] : "추가 과목 입력 (선택)"}" />
        </div>
      `;
    }).join("");
  }
  openModal("modalCategoryManager");
}

// ---------- Group Activity Plan Board (모둠 활동 게시판) ----------

function renderBoardPosts() {
  const container = document.getElementById("boardPostsList");
  if (!container) return;

  const filtered =
    state.boardPostFilter === "mentions" && state.role === "student"
      ? state.boardPosts.filter((p) => Array.isArray(p.mentions) && p.mentions.includes(state.currentStudent))
      : state.boardPosts;

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">${
      state.boardPostFilter === "mentions"
        ? "나를 언급한 활동 계획 글이 아직 없어요."
        : "등록된 모둠 활동 계획이 없습니다. '+ 활동 계획 올리기' 버튼으로 첫 글을 올려보세요!"
    }</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((p) => {
      const mentions = Array.isArray(p.mentions) ? p.mentions : [];
      const isMentionedMe = state.role === "student" && mentions.includes(state.currentStudent);
      const canDelete = state.role === "teacher" || (state.currentUser && p.author === state.currentUser.name);

      const mentionChips = mentions.map((m) => `<span class="mention-chip">@${escapeHtml(m)}</span>`).join(" ");
      const attachHtml = p.fileBlob
        ? `
          <div class="comment-attachment">
            <span>${categoryLabel(p.category)} <strong>${escapeHtml(p.fileName)}</strong> (${formatBytes(p.fileSize)})</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn-primary btn-sm" onclick="previewBoardPostFile('${p.id}')">보기</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="downloadBoardPostFile('${p.id}')">저장</button>
            </div>
          </div>
        `
        : "";

      return `
        <article class="item-card ${isMentionedMe ? "mention-highlight" : ""}">
          <div class="item-top">
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span class="tag tag-purple">${escapeHtml(p.groupName || "전체")}</span>
              <span class="hint">${p.authorRole === "teacher" ? "👩‍🏫" : "🧒"} ${escapeHtml(p.author)} · ${formatDateTime(p.createdAt)}</span>
              ${isMentionedMe ? `<span class="tag tag-blue">🔔 나에게 온 안내</span>` : ""}
            </div>
            ${canDelete ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteBoardPost('${p.id}')">삭제</button>` : ""}
          </div>
          <h3 class="item-title">${escapeHtml(p.title)}</h3>
          ${mentionChips ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;"><span class="hint">관련 학생:</span>${mentionChips}</div>` : ""}
          <p class="item-desc">${escapeHtml(p.body)}</p>
          ${attachHtml}
          ${renderCommentsSection("boardpost", p.id)}
        </article>
      `;
    })
    .join("");
}

window.previewBoardPostFile = function (postId) {
  const p = state.boardPosts.find((item) => item.id === postId);
  if (!p || !p.fileBlob) return;
  renderBlobPreview(p.title, p.fileBlob, p.fileName, p.category);
};

window.downloadBoardPostFile = function (postId) {
  const p = state.boardPosts.find((item) => item.id === postId);
  if (!p || !p.fileBlob) return;
  downloadBlob(p.fileBlob, p.fileName);
};

window.deleteBoardPost = async function (postId) {
  if (!confirm("이 활동 계획 게시글을 삭제할까요?")) return;
  await dbDelete(STORES.BOARD_POSTS, postId);
  broadcastLiveSync();
  await loadAllData();
  renderBoardPosts();
  showToast("게시글이 삭제되었습니다.");
};

(function initBoardPostListeners() {
  document.querySelectorAll("#boardPostFilter .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.boardPostFilter = pill.dataset.filter;
      document.querySelectorAll("#boardPostFilter .pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      renderBoardPosts();
    });
  });

  document.getElementById("btnOpenCreateBoardPost").addEventListener("click", () => {
    const groupSelect = document.getElementById("bpGroupName");
    groupSelect.innerHTML = [
      `<option value="학급 전체">학급 전체</option>`,
      ...state.groups.map((g) => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`)
    ].join("");

    const mentionsWrap = document.getElementById("bpMentionsWrap");
    const students = state.accounts.filter((a) => a.role === "student");
    mentionsWrap.innerHTML = students
      .map((s) => `<label><input type="checkbox" name="bpMentions" value="${escapeHtml(s.name)}" /> @${escapeHtml(s.name)}</label>`)
      .join("");

    state.pendingBoardPostFile = null;
    document.getElementById("bpFileInput").value = "";
    document.getElementById("bpFileValidation").className = "validation-msg hidden";
    document.getElementById("btnConfirmBoardPost").disabled = false;
    openModal("modalCreateBoardPost");
  });

  document.getElementById("bpFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const valEl = document.getElementById("bpFileValidation");
    const btn = document.getElementById("btnConfirmBoardPost");
    if (!file) {
      state.pendingBoardPostFile = null;
      valEl.className = "validation-msg hidden";
      btn.disabled = false;
      return;
    }
    const res = await validateMediaFile(file, ["video", "image", "pdf"]);
    state.pendingBoardPostFile = { ...res, file };
    if (!res.ok) {
      valEl.className = "validation-msg error";
      valEl.textContent = `⚠️ ${res.message}`;
      btn.disabled = true;
    } else {
      valEl.className = "validation-msg ok";
      valEl.textContent = `✅ ${res.message}`;
      btn.disabled = false;
    }
  });

  document.getElementById("formCreateBoardPost").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pending = state.pendingBoardPostFile;
    if (pending && !pending.ok) {
      showToast("첨부 파일을 확인해 주세요 (10분 이하 영상, 사진, PDF).");
      return;
    }

    const title = document.getElementById("bpTitle").value.trim();
    const groupName = document.getElementById("bpGroupName").value;
    const body = document.getElementById("bpBody").value.trim();
    const checkedMentions = Array.from(document.querySelectorAll('input[name="bpMentions"]:checked')).map((c) => c.value);

    // Also parse @학생이름 from body
    const studentNames = state.accounts.filter((a) => a.role === "student").map((a) => a.name);
    const mentionSet = new Set(checkedMentions);
    for (const sName of studentNames) {
      if (body.includes(`@${sName}`)) {
        mentionSet.add(sName);
      }
    }
    const mentions = Array.from(mentionSet);

    const author = state.currentUser ? state.currentUser.name : state.currentStudent || "학생";
    const post = {
      id: uid("bpost"),
      title,
      groupName,
      author,
      authorRole: state.role,
      mentions,
      body,
      fileBlob: pending?.file || null,
      fileName: pending?.file ? pending.file.name : "",
      fileSize: pending?.file ? pending.file.size : 0,
      category: pending?.category || "",
      duration: pending?.duration || null,
      createdAt: Date.now()
    };

    await dbPut(STORES.BOARD_POSTS, post);
    const mentionText = mentions.length > 0 ? ` (${mentions.map((m) => `@${m}`).join(" ")})` : "";
    await pushNotification(
      `📋 모둠 활동 계획: ${title}`,
      `${groupName} · ${author}${mentionText}`,
      "boardposts"
    );

    broadcastLiveSync();
    e.target.reset();
    state.pendingBoardPostFile = null;
    await loadAllData();
    renderAll();
    closeModal("modalCreateBoardPost");
    showToast(mentions.length > 0 ? `활동 계획이 등록되고 ${mentions.join(", ")} 학생에게 안내되었어요!` : "활동 계획이 등록되었습니다!");
  });
})();

// ---------- Class Album (사진·영상 앨범) ----------

function renderAlbum() {
  const container = document.getElementById("albumList");
  if (!container) return;

  for (const u of state.albumThumbUrls) {
    URL.revokeObjectURL(u);
  }
  state.albumThumbUrls = [];

  const filtered =
    state.albumTypeFilter === "all"
      ? state.album
      : state.album.filter((item) => item.category === state.albumTypeFilter);

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">등록된 사진이나 영상이 없습니다. '+ 사진·영상 올리기' 버튼으로 학급 추억을 올려보세요!</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const thumbUrl = item.fileBlob ? URL.createObjectURL(item.fileBlob) : "";
      if (thumbUrl) state.albumThumbUrls.push(thumbUrl);

      const canDelete = state.role === "teacher" || (state.currentUser && item.uploader === state.currentUser.name);
      const mediaHtml =
        item.category === "video"
          ? `<video src="${thumbUrl}" muted preload="metadata"></video>${item.duration ? `<span class="album-duration-badge">🎬 ${formatDuration(item.duration)}</span>` : ""}`
          : `<img src="${thumbUrl}" alt="${escapeHtml(item.title)}" />`;

      return `
        <article class="item-card">
          <div class="album-thumb" onclick="previewAlbumItem('${item.id}')">${mediaHtml}</div>
          <div class="item-top">
            <span class="tag ${item.category === "video" ? "tag-purple" : "tag-blue"}">${item.category === "video" ? "🎬 영상" : "🖼️ 사진"}</span>
            <span class="tag tag-gray">${escapeHtml(item.tag || "학급 일상")}</span>
          </div>
          <h3 class="item-title">${escapeHtml(item.title)}</h3>
          ${item.description ? `<p class="item-desc">${escapeHtml(item.description)}</p>` : ""}
          <div class="item-meta">
            <span>👤 ${escapeHtml(item.uploader)}</span>
            <span>📅 ${escapeHtml(item.date || "")}</span>
          </div>
          <div class="item-actions">
            <button type="button" class="btn btn-primary btn-sm" onclick="previewAlbumItem('${item.id}')">크게 보기</button>
            <button type="button" class="btn btn-secondary btn-sm" onclick="downloadAlbumItem('${item.id}')">저장</button>
            ${canDelete ? `<button type="button" class="btn btn-danger btn-sm" onclick="deleteAlbumItem('${item.id}')">삭제</button>` : ""}
          </div>
          ${renderCommentsSection("album", item.id)}
        </article>
      `;
    })
    .join("");
}

window.previewAlbumItem = function (id) {
  const item = state.album.find((a) => a.id === id);
  if (!item || !item.fileBlob) return;
  renderBlobPreview(item.title, item.fileBlob, item.fileName, item.category);
};

window.downloadAlbumItem = function (id) {
  const item = state.album.find((a) => a.id === id);
  if (!item || !item.fileBlob) return;
  downloadBlob(item.fileBlob, item.fileName);
};

window.deleteAlbumItem = async function (id) {
  if (!confirm("앨범에서 이 사진/영상을 삭제할까요?")) return;
  await dbDelete(STORES.ALBUM, id);
  broadcastLiveSync();
  await loadAllData();
  renderAlbum();
  showToast("앨범 항목이 삭제되었습니다.");
};

(function initAlbumListeners() {
  document.querySelectorAll("#albumTypeFilter .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.albumTypeFilter = pill.dataset.type;
      document.querySelectorAll("#albumTypeFilter .pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      renderAlbum();
    });
  });

  document.getElementById("btnOpenUploadAlbum").addEventListener("click", () => {
    state.pendingAlbumFile = null;
    document.getElementById("albumFileInput").value = "";
    document.getElementById("albumDate").value = new Date().toISOString().slice(0, 10);
    document.getElementById("albumFileValidation").className = "validation-msg hidden";
    document.getElementById("btnConfirmAlbum").disabled = false;
    openModal("modalUploadAlbum");
  });

  document.getElementById("albumFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const valEl = document.getElementById("albumFileValidation");
    const btn = document.getElementById("btnConfirmAlbum");
    if (!file) {
      state.pendingAlbumFile = null;
      valEl.className = "validation-msg hidden";
      btn.disabled = false;
      return;
    }
    const res = await validateMediaFile(file, ["image", "video"]);
    state.pendingAlbumFile = { ...res, file };
    if (!res.ok) {
      valEl.className = "validation-msg error";
      valEl.textContent = `⚠️ ${res.message}`;
      btn.disabled = true;
    } else {
      document.getElementById("albumMediaKind").value = res.category;
      valEl.className = "validation-msg ok";
      valEl.textContent = `✅ ${res.message}`;
      btn.disabled = false;
    }
  });

  document.getElementById("formUploadAlbum").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pending = state.pendingAlbumFile;
    if (!pending || !pending.ok || !pending.file) {
      showToast("유효한 사진 또는 10분 이하 영상 파일을 선택해 주세요.");
      return;
    }

    const uploader = state.currentUser ? state.currentUser.name : state.currentStudent || "학생";
    const item = {
      id: uid("alb"),
      title: document.getElementById("albumTitle").value.trim(),
      tag: document.getElementById("albumTag").value,
      date: document.getElementById("albumDate").value,
      description: document.getElementById("albumDesc").value.trim(),
      uploader,
      fileName: pending.file.name,
      fileSize: pending.file.size,
      category: pending.category, // "image" | "video"
      duration: pending.duration,
      fileBlob: pending.file,
      createdAt: Date.now()
    };

    await dbPut(STORES.ALBUM, item);
    await pushNotification(
      `🖼️ 새 앨범 ${item.category === "video" ? "영상" : "사진"}`,
      `[${item.tag}] ${item.title} (${uploader})`,
      "album"
    );

    broadcastLiveSync();
    e.target.reset();
    state.pendingAlbumFile = null;
    await loadAllData();
    renderAll();
    closeModal("modalUploadAlbum");
    showToast("학급 앨범에 등록되었습니다!");
  });
})();

// ---------- Academic Year / Multi-Year Class Management ----------

function renderClassManagerList() {
  const list = document.getElementById("classManagerList");
  if (!list) return;

  list.innerHTML = state.classes
    .map((c) => {
      const isActive = c.id === state.activeClassId;
      return `
        <div class="mini-item">
          <div class="mini-item-main">
            <div class="mini-item-title">
              ${escapeHtml(c.name)}
              ${isActive ? `<span class="tag tag-blue">현재 선택</span>` : ""}
              ${c.isArchived ? `<span class="tag tag-gray">이전 학급</span>` : `<span class="tag tag-green">운영 중</span>`}
            </div>
            <div class="mini-item-sub">${c.year}학년도</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${!isActive ? `<button type="button" class="btn btn-primary btn-sm" onclick="switchActiveClass('${c.id}')">이 학급 보기</button>` : ""}
            <button type="button" class="btn btn-secondary btn-sm" onclick="toggleClassArchive('${c.id}')">${c.isArchived ? "운영 중으로" : "이전 학급 보관"}</button>
          </div>
        </div>
      `;
    })
    .join("");
}

window.switchActiveClass = async function (classId) {
  state.activeClassId = classId;
  localStorage.setItem(ACTIVE_CLASS_KEY, classId);
  state.activeDiscussionId = null;
  state.activeGroupId = null;
  await loadAllData();
  renderAll();
  renderClassManagerList();
  const cls = state.classes.find((c) => c.id === classId);
  showToast(`${cls ? cls.name : "학급"}으로 전환했습니다.`);
};

window.toggleClassArchive = async function (classId) {
  if (state.role !== "teacher") return;
  const cls = state.classes.find((c) => c.id === classId);
  if (!cls) return;
  cls.isArchived = !cls.isArchived;
  await dbPut(STORES.CLASSES, cls);
  await loadAllData();
  renderAll();
  renderClassManagerList();
  showToast(cls.isArchived ? "이전 학급으로 보관되었습니다." : "운영 중 학급으로 전환되었습니다.");
};

(function initClassManagerListeners() {
  document.getElementById("classSelector").addEventListener("change", (e) => {
    switchActiveClass(e.target.value);
  });

  document.getElementById("btnOpenClassManager").addEventListener("click", () => {
    if (state.role !== "teacher") return;
    document.getElementById("newClassYear").value = String(new Date().getFullYear() + 1);
    renderClassManagerList();
    openModal("modalClassManager");
  });

  document.getElementById("formCreateClass").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const year = Number(document.getElementById("newClassYear").value);
    const name = document.getElementById("newClassName").value.trim();

    const newCls = {
      id: uid("cls"),
      year,
      name,
      isArchived: false,
      createdAt: Date.now()
    };
    await dbPut(STORES.CLASSES, newCls);
    state.activeClassId = newCls.id;
    localStorage.setItem(ACTIVE_CLASS_KEY, newCls.id);
    e.target.reset();
    await loadAllData();
    renderAll();
    renderClassManagerList();
    closeModal("modalClassManager");
    showToast(`${name} 학급이 새로 개설되었습니다!`);
  });
})();

// ---------- Student Roster Excel (UTF-8 BOM CSV) Export ----------

function csvCell(val) {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function exportStudentRosterCsv() {
  if (state.role !== "teacher") return;
  const students = state.accounts.filter((a) => a.role === "student");
  if (students.length === 0) {
    showToast("다운로드할 학생 명단이 없습니다.");
    return;
  }

  const activeCls = state.classes.find((c) => c.id === state.activeClassId);
  const className = activeCls ? activeCls.name : "우리반";

  const headers = ["번호", "학급", "학생 이름", "로그인 아이디", "비밀번호", "제출 과제 수", "평가 완료 수", "총점", "평균 점수"];
  const rows = students.map((stu, idx) => {
    const subs = state.submissions.filter((s) => s.studentName === stu.name);
    const evaluated = subs.filter((s) => Number.isFinite(s.score));
    const totalScore = evaluated.reduce((sum, s) => sum + s.score, 0);
    const avgScore = evaluated.length > 0 ? Math.round((totalScore / evaluated.length) * 10) / 10 : 0;
    return [
      stu.studentNumber ?? (idx + 1),
      className,
      stu.name,
      stu.username,
      stu.password,
      subs.length,
      evaluated.length,
      totalScore,
      avgScore
    ].map(csvCell).join(",");
  });

  const csvContent = "\uFEFF" + [headers.map(csvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const safeName = className.replace(/[\\/:*?"<>|]/g, "_");
  downloadBlob(blob, `학생명단_${safeName}.csv`);
  showToast("학생 명단 엑셀(CSV) 파일을 다운로드했어요!");
}

document.getElementById("btnExportStudentsExcel").addEventListener("click", exportStudentRosterCsv);

// ---------- Independent Unit Tests Menu (단원평가) ----------

function renderUnitTests() {
  const container = document.getElementById("unitTestsList");
  if (!container) return;

  const filtered =
    state.unitTestSubjectFilter === "all"
      ? state.unitTests
      : state.unitTests.filter((u) => u.subject === state.unitTestSubjectFilter);

  if (filtered.length === 0) {
    container.innerHTML = `<div class="empty-state">등록된 단원평가가 없습니다.${state.role === "teacher" ? " '+ 단원평가 등록' 버튼으로 평가를 추가해 보세요!" : ""}</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((ut) => {
      const due = getDueBadge(ut.date);
      const subs = state.unitTestSubmissions.filter((s) => s.unitTestId === ut.id);
      const mySub = subs.find((s) => s.studentName === state.currentStudent);

      let statusHtml = "";
      let actionButtons = "";

      if (state.role === "teacher") {
        statusHtml = `<span class="tag tag-purple">제출 ${subs.length}건</span>`;
        actionButtons = `
          <button type="button" class="btn btn-primary btn-sm" onclick="openUtSubmissionsModal('${ut.id}')">채점 · 제출 현황 (${subs.length})</button>
          ${ut.fileBlob ? `<button type="button" class="btn btn-secondary btn-sm" onclick="previewUnitTestFile('${ut.id}')">문제지 보기</button>` : ""}
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteUnitTest('${ut.id}')">삭제</button>
        `;
      } else {
        if (mySub) {
          const statusCls = mySub.status === "채점 완료" ? "tag-green" : mySub.status === "다시 제출" ? "tag-red" : "tag-blue";
          const scoreBadge = Number.isFinite(mySub.score) ? ` <span class="tag tag-amber">⭐ ${mySub.score}점</span>` : "";
          statusHtml = `<span style="display:flex;gap:4px;flex-wrap:wrap;"><span class="tag ${statusCls}">${escapeHtml(mySub.status || "제출 완료")}</span>${scoreBadge}</span>`;
          actionButtons = `
            <button type="button" class="btn btn-secondary btn-sm" onclick="previewUtSubmission('${mySub.id}')">내 답안 보기</button>
            <button type="button" class="btn btn-primary btn-sm" onclick="openSubmitUtModal('${ut.id}')">다시 제출</button>
            ${ut.fileBlob ? `<button type="button" class="btn btn-secondary btn-sm" onclick="previewUnitTestFile('${ut.id}')">문제지 보기</button>` : ""}
          `;
        } else {
          statusHtml = `<span class="tag tag-amber">미제출</span>`;
          actionButtons = `
            <button type="button" class="btn btn-primary btn-sm" onclick="openSubmitUtModal('${ut.id}')">결과 제출하기</button>
            ${ut.fileBlob ? `<button type="button" class="btn btn-secondary btn-sm" onclick="previewUnitTestFile('${ut.id}')">문제지 보기</button>` : ""}
          `;
        }
      }

      const teacherFeedback =
        state.role === "student" && mySub && mySub.feedback
          ? `<div class="info-box"><strong>👩‍🏫 선생님 평가:</strong> ${escapeHtml(mySub.feedback)}</div>`
          : "";

      return `
        <article class="item-card">
          <div class="item-top">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <span class="tag tag-blue">${escapeHtml(ut.subject)}</span>
              <span class="tag ${due.cls}">${due.text}</span>
            </div>
            ${statusHtml}
          </div>
          <h3 class="item-title">${escapeHtml(ut.title)}</h3>
          <p class="item-desc">${escapeHtml(ut.description)}</p>
          <div class="item-meta">
            <span>📅 평가일: ${escapeHtml(ut.date)}</span>
            ${ut.fileName ? `<span>📎 ${escapeHtml(ut.fileName)}</span>` : ""}
          </div>
          ${teacherFeedback}
          <div class="item-actions">${actionButtons}</div>
          ${renderCommentsSection("unittest", ut.id)}
        </article>
      `;
    })
    .join("");
}

window.previewUnitTestFile = function (utId) {
  const ut = state.unitTests.find((u) => u.id === utId);
  if (!ut || !ut.fileBlob) return;
  renderBlobPreview(`${ut.title} (참고/문제지)`, ut.fileBlob, ut.fileName, ut.category);
};

window.deleteUnitTest = async function (utId) {
  if (state.role !== "teacher") return;
  if (!confirm("이 단원평가를 삭제할까요? 제출 및 점수 기록도 함께 삭제됩니다.")) return;
  await dbDelete(STORES.UNIT_TESTS, utId);
  const subs = state.unitTestSubmissions.filter((s) => s.unitTestId === utId);
  for (const s of subs) {
    await dbDelete(STORES.UNIT_TEST_SUBMISSIONS, s.id);
  }
  broadcastLiveSync();
  await loadAllData();
  renderAll();
  showToast("단원평가가 삭제되었습니다.");
};

window.openSubmitUtModal = function (utId) {
  const ut = state.unitTests.find((u) => u.id === utId);
  if (!ut) return;
  document.getElementById("submitUtId").value = ut.id;
  document.getElementById("submitUtNote").value = "";
  document.getElementById("submitUtFileInput").value = "";
  state.pendingSubmitUtFile = null;
  document.getElementById("submitUtFileValidation").className = "validation-msg hidden";
  document.getElementById("btnConfirmSubmitUt").disabled = false;
  document.getElementById("submitUtInfo").innerHTML = `<strong>${escapeHtml(ut.title)}</strong> (${escapeHtml(ut.subject)} · ${ut.date})`;
  openModal("modalSubmitUnitTest");
};

window.previewUtSubmission = function (subId) {
  const sub = state.unitTestSubmissions.find((s) => s.id === subId);
  if (!sub || !sub.fileBlob) return;
  renderBlobPreview(`${sub.studentName} 학생 단원평가 답안`, sub.fileBlob, sub.fileName, sub.category);
};

window.downloadUtSubmission = function (subId) {
  const sub = state.unitTestSubmissions.find((s) => s.id === subId);
  if (!sub || !sub.fileBlob) return;
  downloadBlob(sub.fileBlob, sub.fileName);
};

window.openUtSubmissionsModal = function (utId) {
  const ut = state.unitTests.find((u) => u.id === utId);
  if (!ut) return;
  const subs = state.unitTestSubmissions.filter((s) => s.unitTestId === utId);
  document.getElementById("utSubmissionsTitle").textContent = `📊 채점 현황: ${ut.title}`;
  const body = document.getElementById("utSubmissionsBody");

  if (subs.length === 0) {
    body.innerHTML = `<div class="empty-state">아직 제출한 학생이 없습니다.</div>`;
  } else {
    body.innerHTML = subs
      .map(
        (s) => `
        <div class="submission-row">
          <div class="submission-row-top">
            <div>
              <strong>${escapeHtml(s.studentName)}</strong>
              <span class="tag tag-gray">${categoryLabel(s.category)}</span>
              <span class="hint"> · ${formatBytes(s.fileSize)} · ${formatDateTime(s.submittedAt)}</span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm" onclick="previewUtSubmission('${s.id}')">보기</button>
              <button type="button" class="btn btn-secondary btn-sm" onclick="downloadUtSubmission('${s.id}')">다운로드</button>
            </div>
          </div>
          ${s.note ? `<div class="hint">💬 학생 메모: ${escapeHtml(s.note)}</div>` : ""}
          <form class="feedback-form" onsubmit="saveUtSubmissionGrade(event, '${s.id}', '${utId}')">
            <select name="status" class="select-input">
              <option value="제출 완료" ${s.status === "제출 완료" ? "selected" : ""}>제출 완료</option>
              <option value="채점 완료" ${s.status === "채점 완료" ? "selected" : ""}>채점 완료</option>
              <option value="다시 제출" ${s.status === "다시 제출" ? "selected" : ""}>다시 제출</option>
            </select>
            <input type="number" name="score" min="0" max="100" value="${Number.isFinite(s.score) ? s.score : ""}" placeholder="점수(0~100)" />
            <input type="text" name="feedback" value="${escapeHtml(s.feedback || "")}" placeholder="평가 코멘트를 입력하세요" />
            <button type="submit" class="btn btn-secondary btn-sm">저장</button>
          </form>
          ${renderCommentsSection("utsubmission", s.id, { defaultOpen: true })}
        </div>
      `
      )
      .join("");
  }

  openModal("modalUtSubmissions");
};

window.saveUtSubmissionGrade = async function (event, subId, utId) {
  event.preventDefault();
  const form = event.target;
  const sub = state.unitTestSubmissions.find((s) => s.id === subId);
  if (!sub) return;

  sub.status = form.status.value;
  const rawScore = form.score.value.trim();
  sub.score = rawScore === "" ? null : Math.max(0, Math.min(100, Number(rawScore)));
  sub.feedback = form.feedback.value.trim();
  await dbPut(STORES.UNIT_TEST_SUBMISSIONS, sub);

  const ut = state.unitTests.find((u) => u.id === utId);
  const scoreMsg = Number.isFinite(sub.score) ? ` · ${sub.score}점` : "";
  await pushNotification(
    `📊 단원평가 채점: ${ut ? ut.title : "단원평가"}`,
    `${sub.studentName} 학생의 단원평가가 '${sub.status}${scoreMsg}' 처리되었어요.`,
    "unittests"
  );

  broadcastLiveSync();
  renderAll();
  showToast("단원평가 점수와 코멘트가 저장되었습니다.");
};

(function initUnitTestListeners() {
  document.getElementById("btnOpenCreateUnitTest").addEventListener("click", () => {
    state.pendingNewUtFile = null;
    document.getElementById("newUtFileInput").value = "";
    document.getElementById("newUtDate").value = new Date().toISOString().slice(0, 10);
    document.getElementById("newUtFileValidation").className = "validation-msg hidden";
    document.getElementById("btnConfirmCreateUnitTest").disabled = false;
    openModal("modalCreateUnitTest");
  });

  document.getElementById("newUtFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const valEl = document.getElementById("newUtFileValidation");
    const btn = document.getElementById("btnConfirmCreateUnitTest");
    if (!file) {
      state.pendingNewUtFile = null;
      valEl.className = "validation-msg hidden";
      btn.disabled = false;
      return;
    }
    const res = await validateMediaFile(file, ["video", "image", "pdf"]);
    state.pendingNewUtFile = { ...res, file };
    if (!res.ok) {
      valEl.className = "validation-msg error";
      valEl.textContent = `⚠️ ${res.message}`;
      btn.disabled = true;
    } else {
      valEl.className = "validation-msg ok";
      valEl.textContent = `✅ ${res.message}`;
      btn.disabled = false;
    }
  });

  document.getElementById("formCreateUnitTest").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.role !== "teacher") return;
    const pending = state.pendingNewUtFile;
    if (pending && !pending.ok) {
      showToast("첨부 파일을 확인해 주세요 (10분 이하 영상, 사진, PDF).");
      return;
    }

    const ut = {
      id: uid("ut"),
      title: document.getElementById("newUtTitle").value.trim(),
      subject: document.getElementById("newUtSubject").value,
      date: document.getElementById("newUtDate").value,
      description: document.getElementById("newUtDesc").value.trim(),
      fileBlob: pending?.file || null,
      fileName: pending?.file ? pending.file.name : "",
      fileSize: pending?.file ? pending.file.size : 0,
      category: pending?.category || "",
      duration: pending?.duration || null,
      createdAt: Date.now()
    };

    await dbPut(STORES.UNIT_TESTS, ut);
    await pushNotification("📊 새 단원평가가 등록되었어요!", `[${ut.subject}] ${ut.title} (${ut.date})`, "unittests");
    broadcastLiveSync();
    e.target.reset();
    state.pendingNewUtFile = null;
    await loadAllData();
    renderAll();
    closeModal("modalCreateUnitTest");
    showToast("단원평가가 등록되었습니다.");
  });

  document.getElementById("submitUtFileInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const valEl = document.getElementById("submitUtFileValidation");
    const btn = document.getElementById("btnConfirmSubmitUt");
    if (!file) {
      state.pendingSubmitUtFile = null;
      valEl.className = "validation-msg hidden";
      btn.disabled = false;
      return;
    }
    const res = await validateMediaFile(file, ["video", "image", "pdf"]);
    state.pendingSubmitUtFile = { ...res, file };
    if (!res.ok) {
      valEl.className = "validation-msg error";
      valEl.textContent = `⚠️ ${res.message}`;
      btn.disabled = true;
    } else {
      valEl.className = "validation-msg ok";
      valEl.textContent = `✅ ${res.message}`;
      btn.disabled = false;
    }
  });

  document.getElementById("formSubmitUnitTest").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pending = state.pendingSubmitUtFile;
    if (!pending || !pending.ok || !pending.file) {
      showToast("유효한 파일(10분 이하 영상, 사진, PDF)을 선택해 주세요.");
      return;
    }

    const unitTestId = document.getElementById("submitUtId").value;
    const studentName = state.currentStudent || (state.currentUser ? state.currentUser.name : "학생");
    const existing = state.unitTestSubmissions.find((s) => s.unitTestId === unitTestId && s.studentName === studentName);

    const sub = {
      id: existing ? existing.id : uid("utsub"),
      unitTestId,
      studentName,
      note: document.getElementById("submitUtNote").value.trim(),
      fileName: pending.file.name,
      fileSize: pending.file.size,
      category: pending.category,
      duration: pending.duration,
      fileBlob: pending.file,
      status: "제출 완료",
      score: existing && Number.isFinite(existing.score) ? existing.score : null,
      feedback: existing?.feedback || "",
      submittedAt: Date.now()
    };

    await dbPut(STORES.UNIT_TEST_SUBMISSIONS, sub);
    const ut = state.unitTests.find((u) => u.id === unitTestId);
    await pushNotification(
      `📊 단원평가 제출: ${studentName}`,
      `'${ut ? ut.title : "단원평가"}' 결과를 제출했어요.`,
      "unittests"
    );

    broadcastLiveSync();
    e.target.reset();
    state.pendingSubmitUtFile = null;
    await loadAllData();
    renderAll();
    closeModal("modalSubmitUnitTest");
    showToast("단원평가 결과가 제출되었습니다!");
  });
})();

// ---------- App Initialization ----------
(async function init() {
  try {
    setupEventListeners();
    await loadAllData();
    renderAll();
  } catch (err) {
    console.error("Init error:", err);
    const errEl = document.getElementById("loginErrorMsg");
    if (errEl) {
      errEl.textContent = `⚠️ 초기화 오류: ${err?.message || err}`;
      errEl.classList.remove("hidden");
    }
  }
})();
