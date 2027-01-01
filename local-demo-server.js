import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { DatabaseSync } from "node:sqlite";
import QRCode from "qrcode";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
const dataFile = resolve(root, "local-demo-data.json");
const defaultDatabaseFile = process.env.LOCALAPPDATA
  ? resolve(process.env.LOCALAPPDATA, "CoDH", "codh.sqlite")
  : resolve(root, "data", "codh.sqlite");
const databaseFile = resolve(process.env.LOCAL_DEMO_DATABASE_PATH || defaultDatabaseFile);
const databaseSchemaFile = resolve(root, "db", "sqlite-schema.sql");
const browserRuntimeModules = new Map([
  ["/vendor/tailwind.js", "@tailwindcss/browser/dist/index.global.js"],
  ["/vendor/react.js", "react/umd/react.production.min.js"],
  ["/vendor/react-dom.js", "react-dom/umd/react-dom.production.min.js"],
  ["/vendor/babel.js", "@babel/standalone/babel.min.js"],
  ["/vendor/jszip.js", "jszip/dist/jszip.min.js"],
]);
const browserRuntimeDirectories = [
  resolve(root, "node_modules"),
  resolve(root, "..", "node_modules"),
  ...(process.env.LOCALAPPDATA
    ? [resolve(process.env.LOCALAPPDATA, "CoDH", "browser-runtime", "node_modules")]
    : []),
];
mkdirSync(dirname(databaseFile), { recursive: true });
const database = new DatabaseSync(databaseFile);
database.exec(readFileSync(databaseSchemaFile, "utf8"));
const maxUploadBytes = 4 * 1024 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isJpeg = bytes => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const dutyScheduleContentType = (fileName, bytes) => {
  const extension = fileName.toLowerCase().split(".").pop();
  if (extension === "pdf" && bytes.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  if (extension === "xlsx" && bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (extension === "xls" && bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    return "application/vnd.ms-excel";
  }
  if (extension === "png" && bytes.subarray(0, pngSignature.length).equals(pngSignature)) return "image/png";
  if (["jpg", "jpeg"].includes(extension) && isJpeg(bytes)) return "image/jpeg";
  if (
    extension === "webp" &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) return "image/webp";
  if (extension === "gif" && ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";
  return null;
};
const leaveCreditKeys = [
  "vacation",
  "sick",
  "mandatoryForced",
  "maternity",
  "paternity",
  "specialPrivilege",
  "soloParent",
  "study",
  "vawc",
  "rehabilitation",
  "specialLeaveForWomen",
  "specialEmergency",
  "adoption",
  "wellness",
];
const isValidLeaveCreditRecord = value => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, credit]) =>
    leaveCreditKeys.includes(key) &&
    (credit === null ||
      (typeof credit === "number" &&
        Number.isFinite(credit) &&
        credit >= 0 &&
        credit <= 9999.99 &&
        Math.abs(credit * 100 - Math.round(credit * 100)) < 1e-8))
  );
};

const initialState = () => ({
  users: [
    { id: "emp-admin", name: "Demo Admin", email: "admin@codh.local", role: "Admin", dept: "System Administration", title: "System Administrator", avatar: "", password: "123456", status: "Approved" },
    { id: "emp-101", name: "Juan Cruz", email: "juan.cruz@company.com", role: "Employee", dept: "Medical Section", title: "Senior Medical Specialist", avatar: "", password: "password123", status: "Approved" },
    { id: "mgr-201", name: "Alex Reyes", email: "alex.reyes@company.com", role: "Department Head", dept: "Medical Section", headOfDept: "Medical Section", title: "Chief Medical Supervisor", avatar: "", password: "password123", status: "Approved" },
    { id: "hr-301", name: "Morgan Santos", email: "hr@hospital.gov", role: "Human Resource", dept: "Human Resource Department", title: "Human Resource Officer", avatar: "", password: "password123", status: "Approved" },
    { id: "admin-off-5", name: "Atty. Clara Vance", email: "clara.vance@hospital.gov", role: "Administrative Officer V", dept: "Administrative Section", title: "Administrative Officer V", avatar: "", password: "password123", status: "Approved" },
    { id: "chief-hosp", name: "Dr. Roberto Mendoza", email: "roberto.mendoza@hospital.gov", role: "Chief of Hospital", dept: "Executive Office", title: "Chief of Hospital", avatar: "", password: "password123", status: "Approved" },
  ],
  requests: [],
  notifications: [],
  dutySchedules: [],
  archives: [],
  announcements: [],
  suggestions: [],
  publicChatMessages: [],
  positionTitles: [],
  attachments: {},
  profileMedia: {},
});

const storedState = database.prepare("SELECT state_json FROM local_demo_state WHERE id = 1").get();
const state = storedState
  ? JSON.parse(storedState.state_json)
  : existsSync(dataFile)
    ? JSON.parse(readFileSync(dataFile, "utf8"))
    : initialState();
const publicChatPresence = new Map();
state.profileMedia ||= {};
state.announcements ||= [];
state.suggestions ||= [];
state.publicChatMessages ||= [];
const IT_SERVICE_REQUEST_TYPE = "IT Service Request";
const IT_DEPARTMENT_NAME = "Information and Technology Department";
const isInformationTechnologyDepartmentHead = user =>
  user?.role === "Department Head" &&
  user?.status === "Approved" &&
  (user.headOfDept || user.dept) === IT_DEPARTMENT_NAME;
const isAnnouncementManager = user =>
  user?.status === "Approved" &&
  (user.role === "Admin" ||
    user.role === "Human Resource" ||
    (user.role === "Department Head" && (user.headOfDept || user.dept) === "Human Resource Department"));
const saveState = () => database.prepare(`
  INSERT INTO local_demo_state (id, state_json, updated_at)
  VALUES (1, ?, CURRENT_TIMESTAMP)
  ON CONFLICT (id) DO UPDATE SET
    state_json = excluded.state_json,
    updated_at = CURRENT_TIMESTAMP
`).run(JSON.stringify(state));
const purgeExpiredAnnouncements = () => {
  const remaining = state.announcements.filter(announcement => {
    if (typeof announcement.expiresAt !== "string") return true;
    const expiresAt = Date.parse(announcement.expiresAt);
    return !Number.isFinite(expiresAt) || expiresAt > Date.now();
  });
  if (remaining.length === state.announcements.length) return 0;
  const deletedCount = state.announcements.length - remaining.length;
  state.announcements = remaining;
  saveState();
  return deletedCount;
};
let migratedState = false;
if (!Array.isArray(state.dutySchedules)) {
  state.dutySchedules = [];
  migratedState = true;
}
state.positionTitles ||= [];
for (const user of state.users) {
  if (user.leaveCredits && Object.prototype.hasOwnProperty.call(user.leaveCredits, "specialWomen")) {
    if (!Object.prototype.hasOwnProperty.call(user.leaveCredits, "specialLeaveForWomen")) {
      user.leaveCredits.specialLeaveForWomen = user.leaveCredits.specialWomen;
    }
    delete user.leaveCredits.specialWomen;
    migratedState = true;
  }
  if (!user.employmentType) {
    user.employmentType = "Contract of Service";
    migratedState = true;
  }
  if (!Array.isArray(user.salaryHistory)) {
    user.salaryHistory = [];
    migratedState = true;
  }
  const title = String(user.title || "").trim();
  if (title && !state.positionTitles.some(item =>
    String(item.title || "").trim().toLocaleLowerCase() === title.toLocaleLowerCase()
  )) {
    state.positionTitles.push({
      id: `position-${Date.now()}-${randomBytes(3).toString("hex")}`,
      title,
      createdAt: new Date().toISOString(),
    });
    migratedState = true;
  }
}
if (!state.users.some(user => user.role === "Human Resource")) {
  state.users.push({
    id: "hr-301",
    name: "Morgan Santos",
    email: "hr@hospital.gov",
    role: "Human Resource",
    dept: "Human Resource Department",
    title: "Human Resource Officer",
    avatar: "",
    employmentType: "Contract of Service",
    salary: null,
    salaryHistory: [],
    password: "password123",
    status: "Approved",
  });
  if (!state.positionTitles.some(item =>
    String(item.title || "").trim().toLocaleLowerCase() === "human resource officer"
  )) {
    state.positionTitles.push({
      id: `position-${Date.now()}-${randomBytes(3).toString("hex")}`,
      title: "Human Resource Officer",
      createdAt: new Date().toISOString(),
    });
  }
  migratedState = true;
}
const departmentHeadApplicantIds = new Set(
  state.users.filter(user => user.role === "Department Head").map(user => user.id),
);
const startupNowParts = new Intl.DateTimeFormat("en-PH", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
}).formatToParts(new Date());
const startupYear = startupNowParts.find(part => part.type === "year")?.value;
const startupMonth = startupNowParts.find(part => part.type === "month")?.value;
const startupMonthKey = startupYear && startupMonth ? `${startupYear}-${startupMonth}` : null;
for (const request of state.requests) {
  let filingMonth = null;
  const filed = String(request.dateFiled || "");
  if (/^\d{4}-\d{2}-\d{2}/.test(filed)) filingMonth = filed.slice(0, 7);
  const localeMatch = filed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,|$)/);
  if (localeMatch) filingMonth = `${localeMatch[3]}-${localeMatch[1].padStart(2, "0")}`;
  if (!filingMonth) {
    const actionDate =
      request.type === "Exchange of Duty" ? request.startDate :
        request.type === "Missed Log" ? request.logDate :
          request.type === "Extra Off Request" ? request.extraOffDate :
            request.type === "Leave" ? request.startDate :
              null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(actionDate || ""))) filingMonth = actionDate.slice(0, 7);
  }
  if (
    startupMonthKey &&
    !["Approved", "Rejected", "Lapsed"].includes(request.status) &&
    (request.lapsed || (filingMonth && filingMonth !== startupMonthKey))
  ) {
    request.status = "Lapsed";
    request.lapsed = true;
    request.lapsedAt ||= new Date().toISOString();
    request.lapseReason = "Request moved outside the filing month and can no longer be approved.";
    migratedState = true;
  }
  if (
    departmentHeadApplicantIds.has(request.applicantId) &&
    request.status === "Pending Administrative Officer V Approval" &&
    request.deptHeadApproval === "Not required" &&
    request.hrApproval === "Not required" &&
    request.finalApproval === "Pending"
  ) {
    request.status = "Pending Human Resource Verification";
    request.hrApproval = "Pending";
    migratedState = true;
  } else if (["Pending Administrative Officer V Approval", "Pending Chief of Hospital Approval"].includes(request.status) &&
      request.deptHeadApproval === "Approved") {
    request.status = "Pending Human Resource Verification";
    request.hrApproval = "Pending";
    request.finalApproval = "Pending";
    migratedState = true;
  } else if (!("hrApproval" in request) && request.status === "Pending Dept Head Approval") {
    request.hrApproval = "Pending";
    migratedState = true;
  }
}
if (migratedState || !storedState) saveState();
purgeExpiredAnnouncements();
const announcementExpirySweep = setInterval(purgeExpiredAnnouncements, 60_000);
announcementExpirySweep.unref();
const json = (res, body, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};
const fail = (res, message, status = 400) => json(res, { error: message }, status);
const hashSecurityPin = pin => {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pin, salt, 64).toString("hex")}`;
};
const verifySecurityPin = (pin, stored) => {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(pin, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
const publicUser = ({ password, securityPinHash, privacyNoticeAcceptedAt, securityPinFailedAttempts, securityPinLockedUntil, ...user }) => ({
  ...user,
  hasSecurityPin: Boolean(securityPinHash),
});
let pseiQuoteCache = null;
let currencyRatesCache = null;
const readBody = (req, limit = 1024 * 1024) => new Promise((resolveBody, reject) => {
  const chunks = [];
  let length = 0;
  req.on("data", chunk => {
    length += chunk.length;
    if (length > limit) {
      reject(new Error("Request body is too large."));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => resolveBody(Buffer.concat(chunks)));
  req.on("error", reject);
});

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[0] === "api") {
      const [, resource, id, action] = parts;

      if (resource === "duty-schedules") {
        const userId = url.searchParams.get("userId");
        const actor = state.users.find(user =>
          user.id === userId && user.status === "Approved" && user.role === "Department Head",
        );
        if (!actor) return fail(res, "Only an approved Department Head can access duty schedules.", 403);
        const department = String(actor.headOfDept || actor.dept || "").trim();
        if (!department) return fail(res, "Your account is not assigned to a department.", 403);

        if (!id && req.method === "GET") {
          const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Manila",
            year: "numeric",
            month: "2-digit",
          }).formatToParts(new Date());
          const currentMonth = `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}`;
          const currentMonthStart = new Date(`${currentMonth}-01T00:00:00+08:00`);
          const currentSchedule = state.dutySchedules.find(schedule =>
            schedule.department === department && schedule.month === currentMonth,
          );
          if (!currentSchedule || new Date(currentSchedule.createdAt).getTime() >= currentMonthStart.getTime()) {
            let addedNotification = false;
            const recipients = state.users.filter(user =>
              user.status === "Approved" && (
                (user.role === "Department Head" && String(user.headOfDept || user.dept || "").trim() === department) ||
                user.role === "Administrative Officer V" ||
                user.role === "Chief of Hospital"
              ),
            );
            for (const recipient of recipients) {
              const departmentHash = createHash("sha256").update(department).digest("hex").slice(0, 12);
              const notificationId = `DUTY-MISSING-${currentMonth}-${departmentHash}-${recipient.id}`;
              if (state.notifications.some(notification => notification.id === notificationId)) continue;
              state.notifications.unshift({
                id: notificationId,
                userId: recipient.id,
                title: "Attention: Monthly duty schedule not uploaded on time",
                message: currentSchedule
                  ? `${department}'s duty schedule for ${currentMonth} was not uploaded before the month started and was submitted late.`
                  : `No duty schedule was uploaded for ${department} before ${currentMonth} began.`,
                date: new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila" }).format(new Date()),
                read: false,
                createdAt: new Date().toISOString(),
              });
              addedNotification = true;
            }
            if (addedNotification) saveState();
          }
          const schedules = state.dutySchedules
            .filter(schedule => schedule.department === department)
            .sort((left, right) => right.month.localeCompare(left.month))
            .map(({ bytes: _bytes, ...schedule }) => schedule);
          return json(res, { schedules });
        }

        if (id === "file" && action && req.method === "GET") {
          const schedule = state.dutySchedules.find(item =>
            item.id === action && item.department === department,
          );
          if (!schedule) return fail(res, "Duty schedule not found.", 404);
          res.writeHead(200, {
            "Content-Type": schedule.contentType,
            "Content-Disposition": `attachment; filename="${schedule.fileName.replace(/["\\\r\n]/g, "")}"`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          });
          return res.end(Buffer.from(schedule.bytes, "base64"));
        }

        if (id && !action && req.method === "POST") {
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(id)) return fail(res, "Choose a valid schedule month.");
          const monthStart = new Date(`${id}-01T00:00:00+08:00`);
          const existing = state.dutySchedules.find(schedule =>
            schedule.department === department && schedule.month === id,
          );
          if (existing && monthStart.getTime() <= Date.now()) {
            return fail(res, "A schedule cannot be replaced after its month has started.", 409);
          }
          let encodedFileName = String(req.headers["x-file-name"] || "duty-schedule");
          try {
            encodedFileName = decodeURIComponent(encodedFileName);
          } catch {
            return fail(res, "The uploaded file name is invalid.");
          }
          const fileName = encodedFileName.replace(/[\\/\0\r\n"]/g, "_")
            .trim()
            .slice(0, 200);
          const bytes = await readBody(req, maxUploadBytes);
          if (!bytes.length) return fail(res, "The uploaded file is empty.");
          if (bytes.length > maxUploadBytes) return fail(res, "File is too large. Maximum size is 4 MB.", 413);
          const contentType = dutyScheduleContentType(fileName, bytes);
          if (!contentType) {
            return fail(res, "Upload a valid PDF, Excel (.xls or .xlsx), or PNG, JPEG, GIF, or WebP image.", 415);
          }
          const schedule = {
            id: existing?.id || `DUTY-${Date.now()}-${randomBytes(4).toString("hex")}`,
            department,
            month: id,
            uploadedBy: actor.id,
            fileName,
            contentType,
            size: bytes.length,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            bytes: bytes.toString("base64"),
          };
          if (existing) Object.assign(existing, schedule);
          else state.dutySchedules.push(schedule);
          saveState();
          const { bytes: _bytes, ...publicSchedule } = schedule;
          return json(res, { schedule: publicSchedule }, 201);
        }

        if (id && !action && req.method === "DELETE") {
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(id)) return fail(res, "Choose a valid schedule month.");
          const schedule = state.dutySchedules.find(item =>
            item.department === department && item.month === id,
          );
          if (!schedule) return fail(res, "Duty schedule not found.", 404);
          if (new Date(`${id}-01T00:00:00+08:00`).getTime() <= Date.now()) {
            return fail(res, "A schedule cannot be deleted after its month has started.", 409);
          }
          state.dutySchedules = state.dutySchedules.filter(item => item.id !== schedule.id);
          saveState();
          return json(res, { ok: true });
        }
        return fail(res, "Duty schedule route not found.", 404);
      }

      if (resource === "announcements" && req.method === "GET" && !id) {
        const userId = url.searchParams.get("userId");
        const actor = state.users.find(user => user.id === userId && user.status === "Approved");
        if (!actor) return fail(res, "Sign in with an approved account to view announcements.", 401);
        purgeExpiredAnnouncements();
        const announcements = state.announcements
          .slice()
          .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
          .map(({ id: announcementId, title, message, authorName, expiresAt, createdAt, updatedAt }) => ({
            id: announcementId,
            title,
            message,
            authorName,
            expiresAt: expiresAt || null,
            createdAt,
            updatedAt,
          }));
        return json(res, { announcements });
      }

      if (resource === "announcements" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") && isAnnouncementManager(user),
        );
        if (!actor) return fail(res, "Only approved Admin and Human Resource accounts can publish announcements.", 403);
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!title || title.length > 120) return fail(res, "Enter an announcement title of 120 characters or fewer.");
        if (!message || message.length > 5000) return fail(res, "Enter announcement text of 5,000 characters or fewer.");

        const now = new Date().toISOString();
        const expiresAt = typeof body.expiresAt === "string" ? new Date(body.expiresAt) : null;
        if (!expiresAt || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
          return fail(res, "Choose a future expiration date and time in Philippine time.");
        }
        const created = {
          id: `ANN-${Date.now()}-${randomBytes(4).toString("hex")}`,
          title,
          message,
          authorId: actor.id,
          authorName: actor.name,
          updatedBy: actor.name,
          expiresAt: expiresAt.toISOString(),
          createdAt: now,
          updatedAt: now,
        };
        state.announcements.unshift(created);
        saveState();
        return json(res, {
          announcement: {
            id: created.id,
            title: created.title,
            message: created.message,
            authorName: created.authorName,
            expiresAt: created.expiresAt,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          },
        }, 201);
      }

      if (resource === "announcements" && id && ["PUT", "DELETE"].includes(req.method)) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") && isAnnouncementManager(user),
        );
        if (!actor) return fail(res, "Only approved Admin and Human Resource accounts can manage announcements.", 403);
        const announcement = state.announcements.find(item => item.id === id);
        if (!announcement) return fail(res, "Announcement not found.", 404);

        if (req.method === "DELETE") {
          state.announcements = state.announcements.filter(item => item.id !== id);
          saveState();
          return json(res, { ok: true });
        }

        const title = typeof body.title === "string" ? body.title.trim() : "";
        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!title || title.length > 120) return fail(res, "Enter an announcement title of 120 characters or fewer.");
        if (!message || message.length > 5000) return fail(res, "Enter announcement text of 5,000 characters or fewer.");
        const expiresAt = typeof body.expiresAt === "string" ? new Date(body.expiresAt) : null;
        if (!expiresAt || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
          return fail(res, "Choose a future expiration date and time in Philippine time.");
        }
        announcement.title = title;
        announcement.message = message;
        announcement.updatedBy = actor.name;
        announcement.expiresAt = expiresAt.toISOString();
        announcement.updatedAt = new Date().toISOString();
        saveState();
        return json(res, {
          announcement: {
            id: announcement.id,
            title: announcement.title,
            message: announcement.message,
            authorName: announcement.authorName,
            expiresAt: announcement.expiresAt,
            createdAt: announcement.createdAt,
            updatedAt: announcement.updatedAt,
          },
        });
      }

      if (resource === "suggestions" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const category = typeof body.category === "string" ? body.category.trim() : "";
        const subject = typeof body.subject === "string" ? body.subject.trim() : "";
        const details = typeof body.details === "string" ? body.details.trim() : "";
        const validCategories = [
          "Hospital Transactions & Services",
          "Patient Care",
          "Staff & Customer Service",
          "Facilities & Equipment",
          "Other",
        ];
        if (typeof body.website === "string" && body.website.trim()) {
          return fail(res, "The suggestion could not be accepted.");
        }
        if (!validCategories.includes(category)) return fail(res, "Choose a valid suggestion category.");
        if (!subject || subject.length > 120) return fail(res, "Enter a subject of 120 characters or fewer.");
        if (!details || details.length > 5000) return fail(res, "Enter details of 5,000 characters or fewer.");

        const now = new Date().toISOString();
        const created = {
          id: `SUG-${Date.now()}-${randomBytes(4).toString("hex")}`,
          category,
          subject,
          details,
          status: "New",
          resolutionNote: "",
          reviewedBy: null,
          createdAt: now,
          updatedAt: now,
        };
        state.suggestions.unshift(created);
        saveState();
        return json(res, { id: created.id, status: created.status }, 201);
      }

      if (resource === "suggestions" && id === "qr" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") &&
          user.id === "emp-admin" &&
          user.role === "Admin" &&
          user.status === "Approved",
        );
        if (!actor) return fail(res, "Only the approved System Admin account can generate a suggestion QR code.", 403);
        const suggestionUrl = new URL(`http://${req.headers.host || "127.0.0.1"}`);
        suggestionUrl.pathname = "/";
        suggestionUrl.search = "?public-suggestions=1";
        const dataUrl = await QRCode.toDataURL(suggestionUrl.toString(), {
          errorCorrectionLevel: "M",
          margin: 2,
          width: 320,
        });
        return json(res, { url: suggestionUrl.toString(), dataUrl });
      }

      if (resource === "suggestions" && req.method === "GET" && !id) {
        const userId = url.searchParams.get("userId");
        const actor = state.users.find(user =>
          user.id === userId && user.status === "Approved",
        );
        if (!actor) return fail(res, "Sign in with an approved account to view suggestions.", 401);
        const isReviewer = ["Human Resource", "Administrative Officer V", "Chief of Hospital"].includes(actor.role);
        const records = state.suggestions
          .slice()
          .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
          .slice(0, 500)
          .map(({ id: suggestionId, category, subject, details, status, resolutionNote, createdAt, updatedAt }) => ({
            id: suggestionId,
            category,
            subject,
            details,
            status,
            createdAt,
            updatedAt,
            ...(isReviewer ? { resolutionNote: resolutionNote || "" } : {}),
          }));
        return json(res, { suggestions: records });
      }

      if (resource === "suggestions" && id && req.method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const reviewerRoles = ["Human Resource", "Administrative Officer V", "Chief of Hospital"];
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") &&
          reviewerRoles.includes(user.role) &&
          user.status === "Approved",
        );
        if (!actor) return fail(res, "Only Human Resource, Administrative Officer, and Chief accounts can review suggestions.", 403);
        const statuses = ["New", "In Review", "Addressed", "Closed"];
        const status = String(body.status || "");
        const resolutionNote = typeof body.resolutionNote === "string" ? body.resolutionNote.trim() : "";
        if (!statuses.includes(status)) return fail(res, "Choose a valid suggestion status.");
        if (resolutionNote.length > 5000) return fail(res, "Resolution notes must be 5,000 characters or fewer.");
        const suggestion = state.suggestions.find(item => item.id === id);
        if (!suggestion) return fail(res, "Suggestion not found.", 404);
        suggestion.status = status;
        suggestion.resolutionNote = resolutionNote;
        suggestion.reviewedBy = actor.id;
        suggestion.updatedAt = new Date().toISOString();
        saveState();
        return json(res, {
          id,
          status: suggestion.status,
          resolutionNote: suggestion.resolutionNote,
          updatedAt: suggestion.updatedAt,
        });
      }

      if (resource === "market" && id === "psei" && req.method === "GET") {
        if (pseiQuoteCache && pseiQuoteCache.expiresAt > Date.now()) {
          return json(res, pseiQuoteCache.quote);
        }

        try {
          const response = await fetch(
            "https://query1.finance.yahoo.com/v8/finance/chart/PSEI.PS?range=1d&interval=1m",
            {
              headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
              signal: AbortSignal.timeout(8000),
            },
          );
          if (!response.ok) return fail(res, "The PSEi quote provider is temporarily unavailable.", 502);
          const payload = await response.json();
          const meta = payload.chart?.result?.[0]?.meta;
          const price = meta?.regularMarketPrice;
          const changePercent = meta?.regularMarketChangePercent;
          const previousClose = meta?.previousClose;
          if (
            typeof price !== "number" || !Number.isFinite(price) ||
            typeof changePercent !== "number" || !Number.isFinite(changePercent) ||
            typeof previousClose !== "number" || !Number.isFinite(previousClose)
          ) {
            return fail(res, "The PSEi quote provider returned invalid market data.", 502);
          }

          const quote = {
            symbol: "PSEI.PS",
            currency: meta.currency || "PHP",
            price,
            change: price - previousClose,
            changePercent,
            dayHigh: typeof meta.regularMarketDayHigh === "number" ? meta.regularMarketDayHigh : null,
            dayLow: typeof meta.regularMarketDayLow === "number" ? meta.regularMarketDayLow : null,
            quoteTime: typeof meta.regularMarketTime === "number" ? meta.regularMarketTime * 1000 : null,
          };
          pseiQuoteCache = { expiresAt: Date.now() + 60_000, quote };
          return json(res, quote);
        } catch {
          return fail(res, "Unable to retrieve the latest PSEi quote. Please try again later.", 502);
        }
      }

      if (resource === "market" && id === "currency-rates" && req.method === "GET") {
        if (currencyRatesCache && currencyRatesCache.expiresAt > Date.now()) {
          return json(res, currencyRatesCache.rates);
        }

        try {
          const response = await fetch("https://open.er-api.com/v6/latest/PHP", {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(8000),
          });
          if (!response.ok) return fail(res, "The exchange-rate provider is temporarily unavailable.", 502);
          const payload = await response.json();
          const rawRates = payload.rates;
          if (
            payload.result !== "success" ||
            payload.base_code !== "PHP" ||
            !rawRates ||
            typeof rawRates !== "object" ||
            Array.isArray(rawRates) ||
            !Number.isFinite(payload.time_last_update_unix) ||
            !Number.isFinite(payload.time_next_update_unix) ||
            payload.time_next_update_unix <= payload.time_last_update_unix
          ) {
            return fail(res, "The exchange-rate provider returned invalid data.", 502);
          }

          const entries = Object.entries(rawRates);
          if (
            entries.length < 20 ||
            entries.some(([currency, rate]) =>
              !/^[A-Z]{3}$/.test(currency) ||
              typeof rate !== "number" ||
              !Number.isFinite(rate) ||
              rate <= 0
            )
          ) {
            return fail(res, "The exchange-rate provider returned invalid currency rates.", 502);
          }

          if (rawRates.PHP !== 1 || typeof rawRates.USD !== "number") {
            return fail(res, "The exchange-rate provider did not return PHP and USD rates.", 502);
          }

          const rates = {
            baseCode: "PHP",
            rates: rawRates,
            lastUpdatedAt: payload.time_last_update_unix * 1000,
            nextUpdateAt: payload.time_next_update_unix * 1000,
          };
          currencyRatesCache = {
            expiresAt: Math.max(Date.now() + 60_000, rates.nextUpdateAt),
            rates,
          };
          return json(res, rates);
        } catch {
          return fail(res, "Unable to retrieve Philippine peso exchange rates. Please try again later.", 502);
        }
      }

      if (resource === "profile-media" && req.method === "POST" && id && ["avatar", "signature"].includes(action)) {
        const user = state.users.find(item => item.id === id);
        if (!user) return fail(res, "User not found.", 404);
        const bytes = await readBody(req, maxUploadBytes);
        const encodedName = req.headers["x-file-name"] || "profile-image.png";
        const fileName = decodeURIComponent(String(encodedName)).slice(0, 200);
        if (!bytes.length) return fail(res, "The uploaded file is empty.");
        if (bytes.length > maxUploadBytes) return fail(res, "File is too large. Maximum size is 4 MB.", 413);
        const contentType = bytes.subarray(0, pngSignature.length).equals(pngSignature) && /\.png$/i.test(fileName)
          ? "image/png"
          : isJpeg(bytes) && /\.(jpe?g)$/i.test(fileName)
            ? "image/jpeg"
            : null;
        if (!contentType) return fail(res, "Only valid .png, .jpg, or .jpeg images are allowed.", 415);
        const mediaId = `MEDIA-${Date.now()}-${randomBytes(4).toString("hex")}`;
        state.profileMedia[mediaId] = {
          userId: id,
          mediaType: action,
          fileName,
          contentType,
          size: bytes.length,
          bytes: bytes.toString("base64"),
        };
        saveState();
        return json(res, {
          id: mediaId,
          fileName,
          url: `/api/profile-media/${encodeURIComponent(mediaId)}`,
        }, 201);
      }

      if (resource === "profile-media" && id && req.method === "GET") {
        const media = state.profileMedia[id];
        if (!media) return fail(res, "Profile image not found.", 404);
        res.writeHead(200, {
          "Content-Type": media.contentType,
          "Content-Disposition": `inline; filename="${media.fileName.replace(/["\\\r\n]/g, "")}"`,
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(Buffer.from(media.bytes, "base64"));
      }

      if (resource === "attachments" && req.method === "POST" && !id) {
        const bytes = await readBody(req, maxUploadBytes);
        const encodedName = req.headers["x-file-name"] || "attachment.png";
        const fileName = decodeURIComponent(String(encodedName)).slice(0, 200);
        if (!bytes.length) return fail(res, "The uploaded file is empty.");
        if (bytes.length > maxUploadBytes) return fail(res, "File is too large. Maximum size is 4 MB.", 413);
        const contentType = bytes.subarray(0, pngSignature.length).equals(pngSignature) && /\.png$/i.test(fileName)
          ? "image/png"
          : isJpeg(bytes) && /\.(jpe?g)$/i.test(fileName)
            ? "image/jpeg"
            : null;
        if (!contentType) return fail(res, "Only valid .png, .jpg, or .jpeg images are allowed.", 415);
        const attachmentId = `ATT-${Date.now()}-${randomBytes(4).toString("hex")}`;
        state.attachments[attachmentId] = {
          fileName,
          contentType,
          uploadedBy: req.headers["x-uploaded-by"] || null,
          bytes: bytes.toString("base64"),
        };
        saveState();
        return json(res, { id: attachmentId, fileName }, 201);
      }

      if (resource === "attachments" && id && req.method === "GET") {
        const attachment = state.attachments[id];
        if (!attachment) return fail(res, "Attachment not found.", 404);
        res.writeHead(200, {
          "Content-Type": attachment.contentType || (/\.(jpe?g)$/i.test(attachment.fileName) ? "image/jpeg" : "image/png"),
          "Content-Disposition": `inline; filename="${attachment.fileName.replace(/["\\\r\n]/g, "")}"`,
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(Buffer.from(attachment.bytes, "base64"));
      }

      if (resource === "public-chat" && req.method === "GET" && !id) {
        return json(res, { messages: state.publicChatMessages.slice(-100) });
      }

      if (resource === "public-chat" && req.method === "POST" && id === "presence") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const userId = String(body.userId || "");
        const sender = state.users.find(user => user.id === userId && user.status === "Approved");
        if (!sender) return fail(res, "Sign in with an approved account to use public chat.", 401);
        const now = Date.now();
        const cutoff = now - 60_000;
        for (const [presenceUserId, lastSeenAt] of publicChatPresence) {
          if (lastSeenAt <= cutoff) publicChatPresence.delete(presenceUserId);
        }
        publicChatPresence.set(sender.id, now);
        return json(res, { onlineCount: publicChatPresence.size });
      }

      if (resource === "public-chat" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const senderId = String(body.senderId || "");
        const sender = state.users.find(user => user.id === senderId && user.status === "Approved");
        if (!sender) return fail(res, "Sign in with an approved account to use public chat.", 401);

        const message = typeof body.message === "string" ? body.message.trim() : "";
        if (!message) return fail(res, "Type a message before sending.");
        if (message.length > 500) return fail(res, "Messages must be 500 characters or fewer.");

        const created = {
          id: `CHAT-${Date.now()}-${randomBytes(4).toString("hex")}`,
          senderId: sender.id,
          senderName: sender.name,
          senderRole: sender.role,
          senderAvatar: sender.avatar || null,
          message,
          createdAt: new Date().toISOString(),
        };
        state.publicChatMessages.push(created);
        if (state.publicChatMessages.length > 500) {
          state.publicChatMessages.splice(0, state.publicChatMessages.length - 500);
        }
        saveState();
        return json(res, created, 201);
      }

      if (resource === "public-chat" && id && req.method === "DELETE") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const sender = state.users.find(user =>
          user.id === String(body.userId || "") && user.status === "Approved",
        );
        if (!sender) return fail(res, "Sign in with an approved account to use public chat.", 401);
        const messageIndex = state.publicChatMessages.findIndex(message => message.id === id);
        if (messageIndex < 0) return fail(res, "Public chat message not found.", 404);
        const message = state.publicChatMessages[messageIndex];
        if (message.senderId !== sender.id) {
          return fail(res, "You can only unsend your own messages.", 403);
        }
        state.publicChatMessages.splice(messageIndex, 1);
        saveState();
        return json(res, { ok: true });
      }

      if (resource === "session" && req.method === "GET") {
        return json(res, { localDemo: true });
      }

      if (resource === "logout" && req.method === "POST") {
        return json(res, { ok: true });
      }

      if (resource === "security-pin" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const user = state.users.find(item =>
          item.id === String(body.userId || "") && item.status === "Approved",
        );
        if (!user) return fail(res, "Sign in with an approved account to manage its security PIN.", 401);
        const pin = String(body.pin || "");
        if (!/^\d{6}$/.test(pin)) return fail(res, "Security PIN must be exactly 6 digits.");
        if (body.action === "set") {
          if (user.securityPinHash) return fail(res, "A security PIN is already set for this account.", 409);
          user.securityPinHash = hashSecurityPin(pin);
          user.securityPinFailedAttempts = 0;
          user.securityPinLockedUntil = null;
          saveState();
          return json(res, { ok: true });
        }
        if (body.action !== "verify") return fail(res, "Choose a valid security PIN action.");
        if (!user.securityPinHash) return fail(res, "Create a security PIN before unlocking this account.", 409);
        if (user.securityPinLockedUntil && new Date(user.securityPinLockedUntil).getTime() > Date.now()) {
          return fail(res, "Too many incorrect PIN attempts. Please try again later.", 429);
        }
        if (!verifySecurityPin(pin, user.securityPinHash)) {
          const failedAttempts = (user.securityPinFailedAttempts || 0) + 1;
          if (failedAttempts >= 5) {
            user.securityPinFailedAttempts = 0;
            user.securityPinLockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString();
            saveState();
            return fail(res, "Too many incorrect PIN attempts. Please try again in 15 minutes.", 429);
          }
          user.securityPinFailedAttempts = failedAttempts;
          saveState();
          return fail(res, "Incorrect security PIN.", 401);
        }
        user.securityPinFailedAttempts = 0;
        user.securityPinLockedUntil = null;
        saveState();
        return json(res, { ok: true });
      }

      if (resource === "position-titles" && req.method === "GET") {
        return json(res, {
          titles: [...state.positionTitles]
            .map(({ id: titleId, title }) => ({ id: titleId, title }))
            .sort((left, right) => left.title.localeCompare(right.title)),
        });
      }

      if (resource === "position-titles" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") &&
          user.role === "Human Resource" &&
          user.status === "Approved",
        );
        if (!actor) return fail(res, "Only an approved Human Resource account can add position titles.", 403);
        const title = String(body.title || "").trim();
        if (!title || title.length > 100) return fail(res, "Enter a position title of 100 characters or fewer.");
        if (state.positionTitles.some(item =>
          String(item.title || "").trim().toLocaleLowerCase() === title.toLocaleLowerCase()
        )) {
          return fail(res, "That position title already exists.", 409);
        }
        state.positionTitles.push({
          id: `position-${Date.now()}-${randomBytes(3).toString("hex")}`,
          title,
          createdAt: new Date().toISOString(),
        });
        state.positionTitles.sort((left, right) => left.title.localeCompare(right.title));
        saveState();
        return json(res, {
          title,
          titles: state.positionTitles.map(({ id: titleId, title: positionTitle }) => ({
            id: titleId,
            title: positionTitle,
          })),
        }, 201);
      }

      if (resource === "position-titles" && id && ["PUT", "DELETE"].includes(req.method)) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const actor = state.users.find(user =>
          user.id === String(body.userId || "") &&
          user.role === "Human Resource" &&
          user.status === "Approved",
        );
        if (!actor) return fail(res, "Only an approved Human Resource account can manage position titles.", 403);
        const existing = state.positionTitles.find(item => item.id === id);
        if (!existing) return fail(res, "Position title not found.", 404);

        if (req.method === "PUT") {
          const title = String(body.title || "").trim();
          if (!title || title.length > 100) return fail(res, "Enter a position title of 100 characters or fewer.");
          if (state.positionTitles.some(item =>
            item.id !== id && String(item.title || "").trim().toLocaleLowerCase() === title.toLocaleLowerCase()
          )) {
            return fail(res, "That position title already exists.", 409);
          }
          const previousTitle = String(existing.title || "").trim().toLocaleLowerCase();
          for (const user of state.users) {
            if (String(user.title || "").trim().toLocaleLowerCase() === previousTitle) user.title = title;
          }
          existing.title = title;
          state.positionTitles.sort((left, right) => left.title.localeCompare(right.title));
          saveState();
          return json(res, {
            titles: state.positionTitles.map(({ id: titleId, title: positionTitle }) => ({
              id: titleId,
              title: positionTitle,
            })),
          });
        }

        const normalizedTitle = String(existing.title || "").trim().toLocaleLowerCase();
        if (state.users.some(user =>
          String(user.title || "").trim().toLocaleLowerCase() === normalizedTitle
        )) {
          return fail(res, "This position title is assigned to users and cannot be deleted.", 409);
        }
        state.positionTitles = state.positionTitles.filter(item => item.id !== id);
        saveState();
        return json(res, {
          titles: state.positionTitles.map(({ id: titleId, title }) => ({ id: titleId, title })),
        });
      }

      if (resource === "data" && req.method === "GET") {
        const viewerId = url.searchParams.get("userId");
        const viewer = state.users.find(user => user.id === viewerId && user.status === "Approved");
        const humanResourceDepartmentHeads = state.users.filter(user =>
          user.role === "Department Head" &&
          (user.headOfDept || user.dept) === "Human Resource Department" &&
          user.status === "Approved",
        );
        const humanResourceUsers = humanResourceDepartmentHeads.length
          ? humanResourceDepartmentHeads
          : state.users.filter(user => user.role === "Human Resource" && user.status === "Approved");
        const pendingHrRequests = state.requests.filter(request =>
          request.status === "Pending Human Resource Verification" && (request.hrApproval || "Pending") === "Pending",
        );
        const existingHrNotifications = new Set(
          state.notifications
            .filter(notification => notification.title === "Verification required: Human Resource" && notification.requestId)
            .map(notification => `${notification.userId}:${notification.requestId}`),
        );
        let addedHrNotifications = false;
        for (const request of pendingHrRequests) {
          for (const user of humanResourceUsers) {
            const notificationKey = `${user.id}:${request.id}`;
            if (existingHrNotifications.has(notificationKey)) continue;
            state.notifications.unshift({
              id: `notif-${Date.now()}-${randomBytes(3).toString("hex")}`,
              userId: user.id,
              requestId: request.id,
              title: "Verification required: Human Resource",
              message: `Request ${request.id} is awaiting Human Resource verification.`,
              date: request.approvalDate || request.dateFiled || new Date().toLocaleString(),
              read: false,
            });
            existingHrNotifications.add(notificationKey);
            addedHrNotifications = true;
          }
        }
        if (addedHrNotifications) saveState();
        const finalizedRequests = state.requests.filter(request => ["Approved", "Rejected"].includes(request.status));
        const existingHrCopies = new Set(
          state.archives
            .filter(archive => archive.recipientId)
            .map(archive => `${archive.originalReqId}:${archive.recipientId}`),
        );
        for (const request of finalizedRequests) {
          for (const user of humanResourceUsers) {
            const copyKey = `${request.id}:${user.id}`;
            if (existingHrCopies.has(copyKey)) continue;
            state.archives.unshift({
              id: `ARCH-${Date.now()}-${randomBytes(3).toString("hex")}`,
              originalReqId: request.id,
              applicantId: request.applicantId,
              recipientId: user.id,
              applicantName: request.applicantName,
              type: request.type,
              section: request.section,
              status: request.status,
              archivedDate: request.approvalDate || request.dateFiled,
              reason: request.reason,
            });
            existingHrCopies.add(copyKey);
            migratedState = true;
          }
        }
        if (migratedState) {
          saveState();
          migratedState = false;
        }
        return json(res, {
          users: state.users.map(publicUser),
          requests: state.requests.filter(request =>
            request.type !== IT_SERVICE_REQUEST_TYPE ||
            request.applicantId === viewer?.id ||
            isInformationTechnologyDepartmentHead(viewer),
          ),
          notifications: state.notifications,
          archives: state.archives,
          positionTitles: state.positionTitles.map(({ id, title }) => ({ id, title })),
        });
      }

      if (resource === "login" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const user = state.users.find(item => item.email.toLowerCase() === String(body.email || "").toLowerCase().trim());
        if (!user) return fail(res, "Account not found.", 404);
        const supplied = Buffer.from(String(body.password || ""));
        const expected = Buffer.from(user.password);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return fail(res, "Invalid password.", 401);
        if (user.status === "Pending") return fail(res, "Account pending admin approval.", 403);
        if (user.status === "Deactivated") return fail(res, "Account deactivated by system admin.", 403);
        return json(res, publicUser(user));
      }

      if (resource === "users" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const firstName = String(body.firstName || "").trim();
        const middleName = String(body.middleName || "").trim();
        const lastName = String(body.lastName || "").trim();
        const title = String(body.title || "").trim();
        if (!firstName || !lastName || !title || !body.email || !body.password ||
            !["Contract of Service", "Permanent"].includes(body.employmentType)) {
          return fail(res, "Please provide your first name, last name, position, employment type, email, and password.");
        }
        if (!state.positionTitles.some(item =>
          String(item.title || "").trim().toLocaleLowerCase() === title.toLocaleLowerCase()
        )) {
          return fail(res, "Select a position title from the available list.");
        }
        if (body.privacyNoticeAccepted !== true) return fail(res, "Please acknowledge the privacy notice to register.");
        if (state.users.some(user => user.email.toLowerCase() === String(body.email).toLowerCase().trim())) {
          return fail(res, "An account with this email already exists.", 409);
        }
        const created = {
          id: `emp-${Date.now()}`,
          name: `${lastName}, ${firstName}${middleName ? ` ${middleName}` : ""}`,
          firstName,
          middleName: middleName || null,
          lastName,
          email: String(body.email).trim(),
          role: body.role || "Employee",
          dept: body.dept || null,
          headOfDept: body.headOfDept || null,
          title,
          employmentType: body.employmentType,
          salary: null,
          salaryHistory: [],
          avatar: "",
          password: String(body.password),
          securityPinHash: null,
          privacyNoticeAcceptedAt: new Date().toISOString(),
          securityPinFailedAttempts: 0,
          securityPinLockedUntil: null,
          status: "Pending",
        };
        state.users.push(created);
        saveState();
        return json(res, publicUser(created), 201);
      }

      if (resource === "users" && id && req.method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const user = state.users.find(item => item.id === id);
        if (!user) return fail(res, "User not found.", 404);
        if ("leaveCredits" in body) {
          if (Object.keys(body).length !== 1) {
            return fail(res, "Leave credits must be updated separately from other account fields.");
          }
          if (user.role !== "Employee" || user.status !== "Approved" || user.employmentType !== "Permanent") {
            return fail(res, "Leave credits can only be assigned to approved Permanent employee accounts.");
          }
          const value = body.leaveCredits;
          if (!isValidLeaveCreditRecord(value)) {
            return fail(res, "Each leave balance must be blank or a non-negative number with up to two decimal places.");
          }
          const leaveCredits = Object.fromEntries(leaveCreditKeys.map(key => [
            key,
            Object.prototype.hasOwnProperty.call(value, key)
              ? value[key]
              : user.leaveCredits?.[key] ?? null,
          ]));
          user.leaveCredits = {
            ...leaveCredits,
            updatedAt: new Date().toISOString(),
            updatedBy: "local-demo",
          };
          saveState();
          return json(res, publicUser(user));
        }

        const employmentType = "employmentType" in body
          ? String(body.employmentType || "")
          : user.employmentType || "Contract of Service";
        if (!["Contract of Service", "Permanent"].includes(employmentType)) {
          return fail(res, "Select a valid employment type.");
        }
        const salary = String(body.salary || "").trim();
        if (employmentType === "Permanent" && salary && !/^\d+(?:\.\d{1,2})?$/.test(salary)) {
          return fail(res, "Salary must be a non-negative amount with up to two decimal places.");
        }
        if (employmentType !== "Permanent" && "salary" in body && body.salary !== "") {
          return fail(res, "Salary can only be updated for permanent accounts.");
        }
        const title = "title" in body ? String(body.title || "").trim() : user.title || "";
        if ("title" in body && (!title || !state.positionTitles.some(item =>
          String(item.title || "").trim().toLocaleLowerCase() === title.toLocaleLowerCase()
        ))) {
          return fail(res, "Select a position title from the available list.");
        }
        const hasNameFields = ["firstName", "middleName", "lastName"].some(key => key in body);
        const firstName = hasNameFields ? String(body.firstName ?? user.firstName ?? "").trim() : "";
        const middleName = hasNameFields ? String(body.middleName ?? user.middleName ?? "").trim() : "";
        const lastName = hasNameFields ? String(body.lastName ?? user.lastName ?? "").trim() : "";
        if (hasNameFields && (!firstName || !lastName)) {
          return fail(res, "First name and last name are required.");
        }

        if ("currentPassword" in body || "newPassword" in body) {
          if (!body.currentPassword || !body.newPassword) return fail(res, "Enter your current password and a new password.");
          if (String(body.newPassword).length !== 6) return fail(res, "New password must be exactly 6 characters.");
          const supplied = Buffer.from(String(body.currentPassword));
          const expected = Buffer.from(user.password);
          if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
            return fail(res, "Current password is incorrect.", 401);
          }
          user.password = String(body.newPassword);
        }

        if (body.email && state.users.some(item => item.id !== id && item.email.toLowerCase() === String(body.email).toLowerCase().trim())) {
          return fail(res, "An account with this email already exists.", 409);
        }
        for (const key of ["email", "role", "dept", "headOfDept", "avatar", "signature", "status"]) {
          if (key in body) user[key] = body[key];
        }
        if (hasNameFields) {
          user.firstName = firstName;
          user.middleName = middleName || null;
          user.lastName = lastName;
          user.name = `${lastName}, ${firstName}${middleName ? ` ${middleName}` : ""}`;
        } else if ("name" in body) {
          user.name = String(body.name);
        }
        user.employmentType = employmentType;
        if ("title" in body) user.title = title;
        if (employmentType === "Permanent") {
          if ("salary" in body) {
            if (salary && salary !== user.salary) {
              user.salaryHistory ||= [];
              user.salaryHistory.push({
                id: `SAL-${Date.now()}-${randomBytes(3).toString("hex")}`,
                adjustedAt: new Date().toISOString(),
                previousSalary: user.salary || null,
                newSalary: salary,
              });
              user.salary = salary;
            }
          }
        }
        if (body.password) user.password = body.password;
        saveState();
        return json(res, publicUser(user));
      }

      if (resource === "users" && id && req.method === "DELETE") {
        state.users = state.users.filter(user => user.id !== id);
        saveState();
        return json(res, { ok: true });
      }

      if (resource === "requests" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.type || !body.applicantId) return fail(res, "Missing request type or applicant.");
        const clientRequestId = typeof body.id === "string" ? body.id : null;
        if (clientRequestId && !/^OFF-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientRequestId)) {
          return fail(res, "The offline request ID is invalid.");
        }
        const ensureOfflineRequestNotifications = request => {
          if (!clientRequestId) return;
          const approvedUsers = state.users.filter(user => user.status === "Approved");
          const hasHumanResourceDepartmentHead = approvedUsers.some(user =>
            user.role === "Department Head" &&
            (user.headOfDept || user.dept) === "Human Resource Department",
          );
          const recipients = request.type === IT_SERVICE_REQUEST_TYPE
            ? approvedUsers.filter(isInformationTechnologyDepartmentHead)
            : request.status === "Pending Duty Swap Approval"
            ? approvedUsers.filter(user => user.role === "Employee" && request.taggedUsers?.includes(user.id))
            : request.status === "Pending Human Resource Verification"
              ? approvedUsers.filter(user =>
                (user.role === "Department Head" &&
                  (user.headOfDept || user.dept) === "Human Resource Department") ||
                (!hasHumanResourceDepartmentHead && user.role === "Human Resource"),
              )
              : approvedUsers.filter(user =>
                user.role === "Department Head" &&
                (user.headOfDept || user.dept) === request.section,
              );
          const title = request.type === IT_SERVICE_REQUEST_TYPE
            ? "New IT service request"
            : request.status === "Pending Duty Swap Approval"
            ? "Duty swap approval required"
            : request.status === "Pending Human Resource Verification"
              ? "Verification required: Human Resource"
              : "Approval required: Department Head";
          const message = request.type === IT_SERVICE_REQUEST_TYPE
            ? `${request.applicantName} submitted IT ticket ${request.id}: ${request.itSubject || "IT assistance requested"}.`
            : request.status === "Pending Duty Swap Approval"
            ? `${request.applicantName} requested a duty swap with you for ${request.startDate}. Please accept or decline before department review.`
            : request.status === "Pending Human Resource Verification"
              ? `New request ${request.id} from a Department Head is awaiting Human Resource verification.`
              : `New request ${request.id} is awaiting your review.`;
          for (const recipient of recipients) {
            const notificationId = `OFFNOTIF-${request.id}-${recipient.id}`;
            if (state.notifications.some(notification => notification.id === notificationId)) continue;
            state.notifications.unshift({
              id: notificationId,
              userId: recipient.id,
              requestId: request.id,
              title,
              message,
              date: request.dateFiled || "",
              read: false,
              createdAt: new Date().toISOString(),
            });
          }
          saveState();
        };
        if (clientRequestId) {
          const existing = state.requests.find(request => request.id === clientRequestId);
          if (existing) {
            if (existing.applicantId !== body.applicantId) return fail(res, "This request ID is already in use.", 409);
            let existingArchive = state.archives.find(copy =>
              copy.originalReqId === existing.id && copy.recipientId === existing.applicantId,
            );
            if (!existingArchive) {
              existingArchive = {
                id: `ARCH-${clientRequestId}`,
                originalReqId: existing.id,
                applicantId: existing.applicantId,
                recipientId: existing.applicantId,
                applicantName: existing.applicantName,
                type: existing.type,
                section: existing.section,
                status: existing.status,
                archivedDate: existing.dateFiled || "",
                reason: existing.reason,
              };
              state.archives.unshift(existingArchive);
            }
            ensureOfflineRequestNotifications(existing);
            saveState();
            return json(res, { request: existing, archiveCopy: existingArchive });
          }
        }
        const applicant = state.users.find(user => user.id === body.applicantId);
        const isITServiceRequest = body.type === IT_SERVICE_REQUEST_TYPE;
        const itCategory = typeof body.itCategory === "string" ? body.itCategory.trim() : "";
        const itSubject = typeof body.itSubject === "string" ? body.itSubject.trim() : "";
        const itDescription = typeof body.reason === "string" ? body.reason.trim() : "";
        if (isITServiceRequest) {
          if (!applicant || applicant.status !== "Approved") return fail(res, "Sign in with an approved account to submit an IT ticket.", 401);
          if (![
            "Hardware",
            "Software",
            "Network / Internet",
            "Account / Access",
            "Printer / Peripheral",
            "Other",
          ].includes(itCategory)) return fail(res, "Choose a valid IT service category.");
          if (!itSubject || itSubject.length > 160) return fail(res, "Enter an IT ticket subject of 160 characters or fewer.");
          if (!itDescription || itDescription.length > 5000) return fail(res, "Describe the IT issue in 5,000 characters or fewer.");
        }
        const departmentHeadApplicant = applicant?.role === "Department Head";
        const now = new Date();
        const clientSubmittedAt = clientRequestId && typeof body.ticketSubmittedAt === "string"
          ? new Date(body.ticketSubmittedAt)
          : null;
        const ticketSubmittedAt = isITServiceRequest
          ? clientSubmittedAt && Number.isFinite(clientSubmittedAt.getTime()) && clientSubmittedAt <= now
            ? clientSubmittedAt.toISOString()
            : now.toISOString()
          : null;
        const created = {
          ...body,
          status: isITServiceRequest
            ? "Not Done"
            : body.type === "Exchange of Duty"
              ? "Pending Duty Swap Approval"
              : departmentHeadApplicant
                ? "Pending Human Resource Verification"
                : "Pending Dept Head Approval",
          itCategory: isITServiceRequest ? itCategory : null,
          itSubject: isITServiceRequest ? itSubject : null,
          itRemarks: isITServiceRequest ? "" : null,
          ticketSubmittedAt: isITServiceRequest ? ticketSubmittedAt : null,
          ticketCompletedAt: null,
          reason: isITServiceRequest ? itDescription : body.reason,
          deptHeadApproval: isITServiceRequest || departmentHeadApplicant ? "Not required" : "Pending",
          hrApproval: isITServiceRequest ? "Not required" : "Pending",
          finalApproval: isITServiceRequest ? "Not required" : "Pending",
          id: clientRequestId || `REQ-${new Date().getFullYear()}-${Date.now()}`,
        };
        const archiveCopy = {
          id: clientRequestId ? `ARCH-${clientRequestId}` : `ARCH-${Date.now()}-${randomBytes(3).toString("hex")}`,
          originalReqId: created.id,
          applicantId: created.applicantId,
          recipientId: created.applicantId,
          applicantName: created.applicantName,
          type: created.type,
          section: created.section,
          status: created.status,
          archivedDate: created.dateFiled || new Date().toLocaleString(),
          reason: created.reason,
        };
        state.requests.unshift(created);
        state.archives.unshift(archiveCopy);
        ensureOfflineRequestNotifications(created);
        saveState();
        return json(res, { request: created, archiveCopy }, 201);
      }

      if (resource === "requests" && id && req.method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const index = state.requests.findIndex(request => request.id === id);
        if (index < 0) return fail(res, "Request not found.", 404);
        const existing = state.requests[index];
        if (existing.type === IT_SERVICE_REQUEST_TYPE) {
          const actor = state.users.find(user =>
            user.id === String(body.userId || "") &&
            isInformationTechnologyDepartmentHead(user),
          );
          if (!actor) return fail(res, "Only the approved Information and Technology Department Head can update IT tickets.", 403);
          const status = String(body.status || "");
          if (!["Not Done", "In Progress", "Done"].includes(status)) return fail(res, "Choose a valid IT ticket status.");
          if (typeof body.itRemarks !== "string" || body.itRemarks.length > 5000) {
            return fail(res, "IT remarks must be 5,000 characters or fewer.");
          }
          const updatedAt = new Date();
          state.requests[index] = {
            ...existing,
            status,
            itRemarks: body.itRemarks.trim(),
            ticketCompletedAt: status === "Done"
              ? existing.status === "Done" && existing.ticketCompletedAt
                ? existing.ticketCompletedAt
                : updatedAt.toISOString()
              : null,
            logs: [
              ...(existing.logs || []),
              {
                date: updatedAt.toLocaleString(),
                approvedAt: updatedAt.toISOString(),
                action: `IT ticket marked ${status} by ${actor.name}`,
                user: actor.name,
                userId: actor.id,
              },
            ],
          };
          for (const archive of state.archives.filter(item => item.originalReqId === id)) {
            archive.status = status;
          }
          saveState();
          return json(res, state.requests[index]);
        }
        let filedMonth = null;
        const filed = String(existing.dateFiled || "");
        if (/^\d{4}-\d{2}-\d{2}/.test(filed)) filedMonth = filed.slice(0, 7);
        const localeMatch = filed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,|$)/);
        if (localeMatch) filedMonth = `${localeMatch[3]}-${localeMatch[1].padStart(2, "0")}`;
        const isApprovalAction = body.status || body.approvedAt ||
          Array.isArray(body.logs) && body.logs.some(log =>
            typeof log.action === "string" && /(APPROVE|REJECT) by /.test(log.action));
        if (isApprovalAction && (existing.lapsed || filedMonth)) {
          const nowParts = new Intl.DateTimeFormat("en-PH", {
            timeZone: "Asia/Manila",
            year: "numeric",
            month: "2-digit",
          }).formatToParts(new Date());
          const year = nowParts.find(part => part.type === "year")?.value;
          const month = nowParts.find(part => part.type === "month")?.value;
          if (existing.lapsed || (year && month && filedMonth && filedMonth !== `${year}-${month}`)) {
            existing.lapsed = true;
            existing.status = "Lapsed";
            existing.lapsedAt = new Date().toISOString();
            existing.lapseReason = "Request date moved outside the current month.";
            saveState();
            return fail(res, "This request cannot be approved because its request date is outside the current month. It remains in the records for reporting.", 409);
          }
        }
        state.requests[index] = { ...state.requests[index], ...body, id };
        saveState();
        return json(res, state.requests[index]);
      }

      if (resource === "notifications" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.userId || !body.title || !body.message) return fail(res, "Missing notification fields.");
        const created = { ...body, id: `notif-${Date.now()}`, read: false };
        state.notifications.unshift(created);
        saveState();
        return json(res, created, 201);
      }

      if (resource === "notifications" && id && action === "read" && req.method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const notification = state.notifications.find(item => item.id === id && item.userId === body.userId);
        if (!notification) return fail(res, "Notification not found.", 404);
        notification.read = true;
        saveState();
        return json(res, { ok: true });
      }

      if (resource === "archives" && req.method === "POST" && !id) {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.originalReqId || !body.applicantId || !body.recipientId) return fail(res, "Missing archive fields.");
        const request = state.requests.find(item => item.id === body.originalReqId);
        if (!request) return fail(res, "Request not found.", 404);
        if (!["Approved", "Rejected"].includes(request.status)) return fail(res, "Only completed requests can be archived.", 403);
        if (request.applicantId !== body.applicantId) return fail(res, "Request applicant does not match.", 403);
        const archiveFields = {
          originalReqId: request.id,
          applicantId: request.applicantId,
          recipientId: String(body.recipientId),
          applicantName: request.applicantName,
          type: request.type,
          section: request.section,
          status: request.status,
          archivedDate: request.approvalDate || body.archivedDate || request.dateFiled || "",
          reason: request.reason,
        };
        const existing = state.archives.find(archive =>
          archive.originalReqId === request.id &&
          archive.recipientId === String(body.recipientId)
        );
        if (existing) {
          Object.assign(existing, archiveFields);
          saveState();
          return json(res, existing);
        }
        const created = { ...archiveFields, id: `ARCH-${Date.now()}-${randomBytes(3).toString("hex")}` };
        state.archives.unshift(created);
        saveState();
        return json(res, created, 201);
      }

      return fail(res, "Not found.", 404);
    }

    const requestedPath = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const runtimeModule = browserRuntimeModules.get(requestedPath);
    const filePath = runtimeModule
      ? browserRuntimeDirectories
        .map(directory => resolve(directory, runtimeModule))
        .find(candidate => existsSync(candidate))
      : resolve(root, `.${requestedPath}`);
    if (!filePath) return fail(res, "Browser runtime dependencies are not installed. Run npm install.", 503);
    if (!runtimeModule && filePath !== root && !filePath.startsWith(root + sep)) {
      return fail(res, "Not found.", 404);
    }
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".webmanifest": "application/manifest+json",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".pdf": "application/pdf",
    };
    const contents = readFileSync(filePath);
    res.writeHead(200, { "Content-Type": contentTypes[extname(filePath)] || "application/octet-stream" });
    res.end(contents);
  } catch (error) {
    if (!res.headersSent) fail(res, error.message || "Local demo server error.", error.message?.includes("too large") ? 413 : 500);
    else res.destroy();
    console.error("Local demo server error:", error);
  }
});

const port = Number(process.env.PORT || 4173);
const host = process.env.LOCAL_DEMO_HOST ||
  process.argv.find(argument => argument.startsWith("--host="))?.slice("--host=".length) ||
  "127.0.0.1";
server.listen(port, host, () => {
  console.log(`CoDH local demo is running at http://${host}:${port}`);
  if (host === "0.0.0.0") {
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter(address => address && !address.internal && address.family === "IPv4");
    for (const address of addresses) {
      console.log(`LAN access: http://${address.address}:${port}`);
    }
  }
  console.log("Demo admin: admin@codh.local / 123456");
  console.log(`Data is local to this computer and saved in ${databaseFile}.`);
});
