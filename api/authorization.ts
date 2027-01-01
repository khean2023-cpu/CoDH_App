import type { RequestDocument, UserDocument } from "../db/schema.js";

export const IT_SERVICE_REQUEST_TYPE = "IT Service Request";
export const IT_DEPARTMENT_NAME = "Information and Technology Department";

const isApproved = (user: UserDocument) => user.status === "Approved";

export const isInformationTechnologyDepartmentHead = (user: UserDocument) =>
  isApproved(user) &&
  user.role === "Department Head" &&
  (user.headOfDept || user.dept) === IT_DEPARTMENT_NAME;

const isHumanResourceDepartmentHead = (user: UserDocument) =>
  user.role === "Department Head" &&
  (user.headOfDept || user.dept) === "Human Resource Department";

export const canManageLeaveCredits = (user: UserDocument) =>
  isApproved(user) &&
  (user.role === "Human Resource" || isHumanResourceDepartmentHead(user));

export const canManageAnnouncements = (user: UserDocument) =>
  isApproved(user) && (user.role === "Admin" || canManageLeaveCredits(user));

export const isHumanResourceReviewer = (user: UserDocument, users: UserDocument[]) => {
  const hasHumanResourceDepartmentHead = users.some(candidate =>
    isApproved(candidate) && isHumanResourceDepartmentHead(candidate),
  );
  return isHumanResourceDepartmentHead(user) ||
    (!hasHumanResourceDepartmentHead && user.role === "Human Resource");
};

const isDepartmentHeadApplicant = (request: RequestDocument, users: UserDocument[]) =>
  users.some(candidate => candidate.id === request.applicantId && candidate.role === "Department Head");

export const isRequestLapsed = (request: RequestDocument) => {
  if (request.lapsed) return true;
  if (["Approved", "Rejected", "Lapsed"].includes(request.status)) return request.status === "Lapsed";
  let filedMonth: string | null = null;
  const filed = String(request.dateFiled || "");
  if (/^\d{4}-\d{2}-\d{2}/.test(filed)) filedMonth = filed.slice(0, 7);
  const localeMatch = filed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,|$)/);
  if (localeMatch) filedMonth = `${localeMatch[3]}-${localeMatch[1].padStart(2, "0")}`;
  if (!filedMonth) return false;
  const nowParts = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = nowParts.find(part => part.type === "year")?.value;
  const month = nowParts.find(part => part.type === "month")?.value;
  return Boolean(year && month && filedMonth !== `${year}-${month}`);
};

export const canAccessRequest = (
  user: UserDocument,
  request: RequestDocument,
  users: UserDocument[],
) => {
  if (!isApproved(user)) return false;
  if (user.role === "Admin") return true;
  if (request.type === IT_SERVICE_REQUEST_TYPE) {
    return request.applicantId === user.id || isInformationTechnologyDepartmentHead(user);
  }
  if (request.applicantId === user.id) return true;
  if (user.role === "Employee") {
    return request.type === "Exchange of Duty" &&
      request.status === "Pending Duty Swap Approval" &&
      request.taggedUsers?.includes(user.id) === true;
  }
  if (user.role === "Department Head") {
    return request.section === (user.headOfDept || user.dept) ||
      (isHumanResourceReviewer(user, users) && [
        "Pending Human Resource Verification",
        "Pending Administrative Officer V Approval",
        "Pending Chief of Hospital Approval",
        "Approved",
        "Rejected",
      ].includes(request.status));
  }
  if (isHumanResourceReviewer(user, users)) {
    return [
      "Pending Human Resource Verification",
      "Pending Administrative Officer V Approval",
      "Pending Chief of Hospital Approval",
      "Approved",
      "Rejected",
    ].includes(request.status);
  }
  if (user.role === "Administrative Officer V") {
    return [
      "Pending Administrative Officer V Approval",
      "Pending Chief of Hospital Approval",
      "Approved",
      "Rejected",
    ].includes(request.status);
  }
  if (user.role === "Chief of Hospital") {
    return [
      "Pending Chief of Hospital Approval",
      "Approved",
      "Rejected",
    ].includes(request.status);
  }
  return false;
};

export const getApprovalRole = (
  user: UserDocument,
  request: RequestDocument,
  users: UserDocument[],
) => {
  if (!isApproved(user)) return null;
  if (
    user.role === "Employee" &&
    request.type === "Exchange of Duty" &&
    request.status === "Pending Duty Swap Approval" &&
    request.taggedUsers?.includes(user.id)
  ) return "Covering Employee";
  if (
    user.role === "Department Head" &&
    request.section === (user.headOfDept || user.dept) &&
    request.status === "Pending Dept Head Approval" &&
    request.deptHeadApproval === "Pending"
  ) return "Department Head";
  if (
    isHumanResourceReviewer(user, users) &&
    request.status === "Pending Human Resource Verification" &&
    (request.hrApproval || "Pending") === "Pending"
  ) return "Human Resource";
  if (
    user.role === "Administrative Officer V" &&
    request.status === "Pending Administrative Officer V Approval" &&
    ["Approved", "Not required"].includes(request.deptHeadApproval || "") &&
    ["Approved", "Not required"].includes(request.hrApproval || "") &&
    request.finalApproval === "Pending"
  ) return "Administrative Officer V";
  if (
    user.role === "Chief of Hospital" &&
    request.status === "Pending Chief of Hospital Approval" &&
    request.finalApproval === "Pending Chief of Hospital Approval"
  ) return "Chief of Hospital";
  return null;
};

export const createApprovalUpdate = (
  request: RequestDocument,
  user: UserDocument,
  users: UserDocument[],
  nextStatus: string,
  date: string,
) => {
  if (isRequestLapsed(request)) return null;
  const role = getApprovalRole(user, request, users);
  if (!role) return null;

  const isReject = nextStatus === "Rejected";
  const approvedAt = new Date().toISOString();
  const update: Partial<RequestDocument> = {
    status: nextStatus,
    approvedBy: user.name,
    approvalDate: date,
    approvedAt,
    logs: [
      ...(request.logs || []),
      {
        date,
        approvedAt,
        action: `${isReject ? "REJECT" : "APPROVE"} by ${user.name} (${role})`,
        user: user.name,
        userId: user.id,
        ...(!isReject && user.signature ? { signature: user.signature } : {}),
      },
    ],
  };

  if (role === "Covering Employee") {
    const departmentHeadApplicant = isDepartmentHeadApplicant(request, users);
    const expectedStatus = departmentHeadApplicant
      ? "Pending Human Resource Verification"
      : "Pending Dept Head Approval";
    if (!isReject && nextStatus !== expectedStatus) return null;
    if (!isReject && departmentHeadApplicant) {
      update.deptHeadApproval = "Not required";
      update.hrApproval = "Pending";
    }
  } else if (role === "Department Head") {
    if (!isReject && nextStatus !== "Pending Human Resource Verification") return null;
    update.deptHeadApproval = isReject ? "Rejected" : "Approved";
    if (!isReject) update.hrApproval = "Pending";
  } else if (role === "Human Resource") {
    if (!isReject && nextStatus !== "Pending Administrative Officer V Approval") return null;
    update.hrApproval = isReject ? "Rejected" : "Approved";
  } else if (role === "Administrative Officer V") {
    if (!isReject && nextStatus !== "Pending Chief of Hospital Approval") return null;
    update.finalApproval = isReject ? "Rejected" : "Pending Chief of Hospital Approval";
  } else if (role === "Chief of Hospital") {
    if (!["Approved", "Rejected"].includes(nextStatus)) return null;
    update.finalApproval = nextStatus;
  }

  return update;
};
